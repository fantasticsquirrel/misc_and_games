import type { Pool, PoolClient } from 'pg';
import { DomainError } from './errors.js';

export type TransactionIsolation = 'READ COMMITTED' | 'SERIALIZABLE';

export async function transaction<T>(
  pool: Pool,
  work: (client: PoolClient) => Promise<T>,
  isolation: TransactionIsolation = 'READ COMMITTED',
): Promise<T> {
  const client = await pool.connect().catch(() => {
    throw new DomainError('database-unavailable', 503);
  });
  let begun = false;
  let commitAttempted = false;
  let discard = false;
  try {
    await client.query(`BEGIN ISOLATION LEVEL ${isolation}`);
    begun = true;
    const result = await work(client);
    commitAttempted = true;
    await client.query('COMMIT');
    return result;
  } catch (error) {
    // A failed COMMIT has an uncertain outcome from this process's perspective.
    // Never reuse that connection and never report that the commit could not have succeeded.
    if (commitAttempted) discard = true;
    if (begun) {
      try {
        await client.query('ROLLBACK');
      } catch {
        discard = true;
      }
    }
    throw error;
  } finally {
    client.release(discard);
  }
}
