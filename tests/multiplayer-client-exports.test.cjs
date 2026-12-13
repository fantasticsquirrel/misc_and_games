const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const test = require('node:test');
const { realpathSync } = require('node:fs');
const { fileURLToPath, pathToFileURL } = require('node:url');

// Resolve, don't load: a fresh checkout need not contain the Node build yet.
function resolveClient(...conditions) {
  return execFileSync(process.execPath, [
    ...conditions.map(condition => `--conditions=${condition}`),
    '--input-type=module', '--eval',
    "console.log(import.meta.resolve('@little-game-hub/multiplayer-client'))",
  ], { cwd: path.resolve(__dirname, '../mobile'), encoding: 'utf8' }).trim();
}

const client = path.resolve(__dirname, '../packages/multiplayer-client');
test('Expo web and native both resolve the multiplayer client from source before any build', () => {
  const source = pathToFileURL(require.resolve(path.join(client, 'src/index.ts'))).href;
  assert.equal(resolveClient('react-native'), source);
  assert.equal(resolveClient('browser'), source);
});

test('Node keeps the compiled multiplayer entry for the LAN server', () => {
  // Before the build Node leaves the workspace symlink in the URL because
  // the target doesn't exist. Resolve its package, not the missing file.
  const entry = fileURLToPath(resolveClient());
  const root = path.dirname(path.dirname(entry));
  assert.equal(realpathSync(root), realpathSync(client));
  assert.equal(path.relative(root, entry), path.join('dist','index.js'));
});
