#!/usr/bin/env node
import { createHash, timingSafeEqual } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { get } from 'node:https';
import { basename, resolve } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { Transform } from 'node:stream';

const NODE_VERSION = '22.23.4';
const NODE_ARCHIVE_SHA256 = 'b8492284c76a54baf58d61668dd0e41ee0fc98adabf9503d30f05d08f55b4406';
const ARCHIVE = `node-v${NODE_VERSION}-linux-x64.tar.gz`;
const DIST_ROOT = `https://nodejs.org/dist/v${NODE_VERSION}`;
const MAX_SHASUM_BYTES = 1024 * 1024;
const MAX_ARCHIVE_BYTES = 128 * 1024 * 1024;

function refuse(message) {
  process.stderr.write(`Node runtime fetch refused: ${message}\n`);
  process.exit(1);
}

if (process.getuid?.() === 0) refuse('run the bundle build as an unprivileged user');
if (process.platform !== 'linux' || process.arch !== 'x64') {
  refuse(`the LAN artifact embeds Linux x64 Node; builder is ${process.platform}/${process.arch}`);
}
if (process.argv.length !== 3) refuse('usage: node fetch-node-runtime.mjs OUTPUT_DIRECTORY');

const outputDirectory = resolve(process.argv[2]);
await mkdir(outputDirectory, { recursive: true, mode: 0o700 });

function request(url, onResponse) {
  return new Promise((resolveRequest, rejectRequest) => {
    const requestHandle = get(url, {
      headers: { 'user-agent': 'little-game-hub-reproducible-builder/1' },
      timeout: 30_000,
    }, response => {
      if (response.statusCode !== 200) {
        response.resume();
        rejectRequest(new Error(`${url} returned HTTP ${response.statusCode}`));
        return;
      }
      Promise.resolve(onResponse(response)).then(resolveRequest, rejectRequest);
    });
    requestHandle.once('timeout', () => requestHandle.destroy(new Error(`${url} timed out`)));
    requestHandle.once('error', rejectRequest);
  });
}

async function downloadText(url, limit) {
  return request(url, async response => {
    const chunks = [];
    let bytes = 0;
    for await (const chunk of response) {
      bytes += chunk.length;
      if (bytes > limit) throw new Error(`${url} exceeded the ${limit}-byte limit`);
      chunks.push(chunk);
    }
    return Buffer.concat(chunks).toString('utf8');
  });
}

const shasums = await downloadText(`${DIST_ROOT}/SHASUMS256.txt`, MAX_SHASUM_BYTES);
const escapedArchive = ARCHIVE.replaceAll('.', '\\.');
const matching = shasums.split('\n').filter(line => new RegExp(`^[0-9a-f]{64}  ${escapedArchive}$`).test(line));
if (matching.length !== 1) refuse(`official SHASUMS256.txt does not contain exactly one ${ARCHIVE} record`);
const expectedHex = matching[0].slice(0, 64);
if (expectedHex !== NODE_ARCHIVE_SHA256) refuse(`official checksum for ${ARCHIVE} differs from the reviewed exact runtime pin`);

const incomplete = resolve(outputDirectory, `.${ARCHIVE}.incomplete-${process.pid}`);
const archivePath = resolve(outputDirectory, ARCHIVE);
await rm(incomplete, { force: true });
const hash = createHash('sha256');
let archiveBytes = 0;
try {
  await request(`${DIST_ROOT}/${ARCHIVE}`, async response => {
    const meter = new Transform({
      transform(chunk, _encoding, callback) {
        archiveBytes += chunk.length;
        if (archiveBytes > MAX_ARCHIVE_BYTES) {
          callback(new Error(`official Node archive exceeded the ${MAX_ARCHIVE_BYTES}-byte limit`));
          return;
        }
        hash.update(chunk);
        callback(null, chunk);
      },
    });
    await pipeline(response, meter, createWriteStream(incomplete, { flags: 'wx', mode: 0o600 }));
  });
  const actual = hash.digest();
  const expected = Buffer.from(expectedHex, 'hex');
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
    throw new Error(`official SHA-256 mismatch for ${ARCHIVE}`);
  }
  await rename(incomplete, archivePath);
  await writeFile(resolve(outputDirectory, 'SHASUMS256.txt'), shasums, { mode: 0o600 });
  await writeFile(resolve(outputDirectory, `${basename(archivePath)}.sha256`), `${matching[0]}\n`, { mode: 0o600 });
  const savedLine = await readFile(resolve(outputDirectory, `${basename(archivePath)}.sha256`), 'utf8');
  if (savedLine !== `${matching[0]}\n`) throw new Error('saved Node checksum record changed unexpectedly');
} catch (error) {
  await rm(incomplete, { force: true });
  refuse(error instanceof Error ? error.message : 'download failed');
}

process.stdout.write(JSON.stringify({ version: NODE_VERSION, archive: ARCHIVE, sha256: expectedHex }));
