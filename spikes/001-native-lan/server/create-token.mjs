import { randomBytes } from 'node:crypto';
import { constants, open, realpath } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export async function createTokenFile({ output, ttlSeconds = 600, repoRoot = process.cwd(), now = Date.now() }) {
  if (!isAbsolute(output)) throw new Error('output must be an absolute path outside the repository');
  const lexicalOutput = resolve(output);
  const [resolvedRepo, resolvedParent] = await Promise.all([
    realpath(resolve(repoRoot)),
    realpath(dirname(lexicalOutput)),
  ]);
  const resolvedOutput = join(resolvedParent, basename(lexicalOutput));
  const repoRelative = relative(resolvedRepo, resolvedOutput);
  const isOutsideRepo = repoRelative === '..' || repoRelative.startsWith(`..${sep}`) || isAbsolute(repoRelative);
  if (!isOutsideRepo) {
    throw new Error('token material must be created outside the repository');
  }
  const ttl = Number(ttlSeconds);
  if (!Number.isInteger(ttl) || ttl < 60 || ttl > 900) throw new Error('TTL must be 60 to 900 seconds');
  const record = {
    version: 1,
    token: randomBytes(32).toString('base64url'),
    expiresAt: new Date(now + ttl * 1000).toISOString(),
  };
  const handle = await open(resolvedOutput, constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY, 0o600);
  try {
    await handle.writeFile(`${JSON.stringify(record)}\n`, { encoding: 'utf8' });
  } finally {
    await handle.close();
  }
  return { output: resolvedOutput, expiresAt: record.expiresAt };
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length !== 4 || args[0] !== '--out' || args[2] !== '--ttl') {
    throw new Error('usage: node create-token.mjs --out /absolute/path/token.json --ttl 600');
  }
  const result = await createTokenFile({ output: args[1], ttlSeconds: args[3], repoRoot: fileURLToPath(new URL('../../..', import.meta.url)) });
  process.stdout.write(`created protected token file at ${result.output}; expires ${result.expiresAt}\n`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().catch((error) => {
    process.stderr.write(`token creation refused: ${error.message}\n`);
    process.exitCode = 1;
  });
}
