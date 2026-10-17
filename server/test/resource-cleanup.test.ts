import assert from 'node:assert/strict';
import type { Server as HttpServer } from 'node:http';
import { test } from 'node:test';
import { cleanupResources, closeHttp, combineTestAndCleanupErrors } from './resource-cleanup.js';

test('HTTP cleanup registers its completion callback before close can complete', async () => {
  let closeCalls = 0;
  const synchronousServer = {
    close(callback: (error?: Error) => void) {
      closeCalls += 1;
      callback();
      return this;
    },
  } as unknown as Pick<HttpServer, 'close'>;

  await closeHttp(synchronousServer);
  assert.equal(closeCalls, 1);
});

test('resource cleanup times out explicitly, continues later stages, and retains assertion failures', async () => {
  const completed: string[] = [];
  let cleanupError: unknown;
  try {
    await cleanupResources([
      { name: 'stuck resource', run: () => new Promise(() => undefined) },
      { name: 'later resource', run: () => { completed.push('later resource'); } },
    ], 20);
  } catch (error) {
    cleanupError = error;
  }

  assert.deepEqual(completed, ['later resource']);
  assert(cleanupError instanceof AggregateError);
  assert.match(String(cleanupError.errors[0]), /stuck resource.*timed out after 20ms/);

  const assertionError = new assert.AssertionError({ message: 'original assertion failure' });
  const combined = combineTestAndCleanupErrors(assertionError, cleanupError);
  assert(combined instanceof AggregateError);
  assert.equal(combined.errors[0], assertionError);
  assert.equal(combined.errors[1], cleanupError);
});
