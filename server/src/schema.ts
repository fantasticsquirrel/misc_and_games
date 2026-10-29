import { readFile } from 'node:fs/promises';
import type { DatabasePool as Pool } from './database-types.js';

export const SCHEMA_MIGRATIONS = [
  '001_phase_b.sql',
  '002_match_lifecycle.sql',
  '003_operations_readiness.sql',
  '004_capture_globe.sql',
  '005_multiplayer_consent.sql',
  '006_viewer_membership.sql',
  '007_pairing_requests.sql',
] as const;

export async function applySchema(pool: Pool): Promise<void> {
  for (const name of SCHEMA_MIGRATIONS) {
    const migration = await readFile(new URL(`../../migrations/${name}`, import.meta.url), 'utf8');
    await pool.query(migration);
  }
}
