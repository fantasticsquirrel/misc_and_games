import assert from 'node:assert/strict';
import test from 'node:test';
import type { Pool, PoolClient } from 'pg';
import { transaction } from '../src/database.js';
import { DomainError } from '../src/errors.js';

function fakePool(queries: (sql: string) => Promise<unknown>, released: boolean[]): Pool {
  const client = {
    query: (sql: string) => queries(sql),
    release: (discard?: boolean) => released.push(discard === true),
  } as unknown as PoolClient;
  return { connect: async () => client } as unknown as Pool;
}

test('transaction discards a connection after rollback failure while preserving the original error', async () => {
  const released: boolean[] = [];
  const original = new Error('work failed');
  const pool = fakePool(async sql => {
    if (sql === 'ROLLBACK') throw new Error('rollback failed');
    return {};
  }, released);
  await assert.rejects(transaction(pool, async () => { throw original; }), error => error === original);
  assert.deepEqual(released, [true]);
});

test('transaction discards a connection when COMMIT has an uncertain result', async () => {
  const released: boolean[] = [];
  const pool = fakePool(async sql => {
    if (sql === 'COMMIT') throw new Error('commit response lost');
    return {};
  }, released);
  await assert.rejects(transaction(pool, async () => 'result'), /commit response lost/);
  assert.deepEqual(released, [true]);
});

test('transaction maps pool connection failure to a sanitized unavailable error', async () => {
  const pool = { connect: async () => { throw new Error('socket detail'); } } as unknown as Pool;
  await assert.rejects(
    transaction(pool, async () => undefined),
    error => error instanceof DomainError && error.code === 'database-unavailable' && error.status === 503,
  );
});
