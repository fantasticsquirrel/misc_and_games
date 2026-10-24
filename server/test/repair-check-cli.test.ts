import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseRepairCheckArguments } from '../src/repair-check-cli.js';

test('repair validation CLI admits only exact read-only files or ready requests', () => {
  for (const mode of ['files', 'ready'] as const) {
    assert.deepEqual(parseRepairCheckArguments([mode, '--config', '/etc/little-game-hub/server.json']), {
      mode, configPath: '/etc/little-game-hub/server.json',
    });
  }
  for (const rejected of [
    [], ['files'], ['start', '--config', '/etc/little-game-hub/server.json'],
    ['files', '--config', 'relative.json'], ['files', '--config', '/etc/../server.json'],
    ['files', '--config', '/etc/server.json\0'], ['files', '--config', '/etc/server.json', '--yes'],
    ['files', '--config', '/etc/server.json', '--config', '/other.json'],
    ['files', '--anything', '/etc/server.json'], ['--config', '/etc/server.json', 'files'],
  ]) assert.throws(() => parseRepairCheckArguments(rejected), /Usage: files\|ready --config ABSOLUTE_PATH/);
});
