import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const sourceDirectory = fileURLToPath(new URL('../src/', import.meta.url));
const entries = [
  { filename: 'cli.js', refusal: /Production startup refused: Usage:/ },
  { filename: 'admin-cli.js', refusal: /Local admin action refused: Usage:/ },
  { filename: 'operations-cli.js', refusal: /Operation refused: Operation and explicit option\/value pairs are required/ },
  { filename: 'repair-check-cli.js', refusal: /Repair validation refused: Usage:/ },
  { filename: 'device-status-cli.js', refusal: /Devices snapshot unavailable/ },
  { filename: 'pairing-requests-cli.js', refusal: /Pairing approval refused/ },
] as const;

for (const entry of entries) {
  for (const invocation of ['canonical', 'directory-symlink', 'file-symlink'] as const) {
    test(`${entry.filename} validates arguments through ${invocation}, never silently succeeding`, async context => {
      const directory = await mkdtemp(join(tmpdir(), 'lgh-cli-entry-'));
      context.after(() => rm(directory, { recursive: true, force: true }));
      let executable = join(sourceDirectory, entry.filename);
      if (invocation === 'directory-symlink') {
        const current = join(directory, 'current');
        await symlink(sourceDirectory, current, 'dir');
        executable = join(current, entry.filename);
      } else if (invocation === 'file-symlink') {
        const alias = join(directory, 'entry.mjs');
        await symlink(executable, alias, 'file');
        executable = alias;
      }
      const result = spawnSync(process.execPath, ['--disable-warning=MODULE_TYPELESS_PACKAGE_JSON', executable], {
        env: { PATH: process.env.PATH ?? '/usr/bin:/bin', HOME: directory, NODE_ENV: 'production' },
        encoding: 'utf8', timeout: 15_000,
      });
      assert.equal(result.error, undefined);
      assert.equal(result.signal, null);
      assert.equal(result.status, 1, `invalid arguments must reach the CLI: ${result.stdout}${result.stderr}`);
      assert.equal(result.stdout, '');
      assert.match(result.stderr, entry.refusal);
    });
  }
}

for (const filename of ['cli.js', 'admin-cli.js', 'repair-check-cli.js', 'device-status-cli.js', 'pairing-requests-cli.js']) {
  test(`${filename} may be imported without executing a command`, () => {
    const executable = join(sourceDirectory, filename);
    const result = spawnSync(process.execPath, [
      '--disable-warning=MODULE_TYPELESS_PACKAGE_JSON',
      '--input-type=module', '-e',
      'import { pathToFileURL } from "node:url"; await import(pathToFileURL(process.argv[1])); process.stdout.write("imported\\n");',
      executable,
    ], {
      env: { PATH: process.env.PATH ?? '/usr/bin:/bin', HOME: '/nonexistent', NODE_ENV: 'production' },
      encoding: 'utf8', timeout: 15_000,
    });
    assert.equal(result.error, undefined);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, 'imported\n');
    assert.equal(result.stderr, '');
  });
}
