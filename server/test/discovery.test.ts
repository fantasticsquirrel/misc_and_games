import assert from 'node:assert/strict';
import test from 'node:test';
import { parseDiscoveryQuery, validateDiscoveryCursor } from '../src/discovery.js';

test('discovery cursors retain exact microsecond precision and accept an omitted first-page cursor', () => {
  const cursor = { createdAt: '2026-01-01T00:00:00.123456Z', id: '12345678-1234-4123-8123-123456789012' };
  const params = new URLSearchParams({ beforeCreatedAt: cursor.createdAt, beforeId: cursor.id });
  assert.deepEqual(parseDiscoveryQuery(new URL(`https://local/v1/matches?${params}`)), cursor);
  assert.equal(parseDiscoveryQuery(new URL('https://local/v1/matches')), undefined);
  assert.doesNotThrow(() => validateDiscoveryCursor(undefined));
});

test('discovery cursor validation rejects partial, duplicated, credential and invalid calendar queries', () => {
  const valid = '?beforeCreatedAt=2026-01-01T00%3A00%3A00.123456Z&beforeId=12345678-1234-4123-8123-123456789012';
  for (const query of ['?beforeId=x', '?beforeCreatedAt=bad&beforeId=x', `${valid}&beforeId=x`, `${valid}&sessionToken=secret`,
    '?sinceRevision=0', valid.replace('2026-01-01', '2026-02-30'), valid.replace('00%3A00%3A00', '25%3A00%3A00')]) {
    assert.throws(() => parseDiscoveryQuery(new URL(`https://local/v1/matches${query}`)), { code: 'invalid-request' });
  }
});
