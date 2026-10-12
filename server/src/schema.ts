import { readFile } from 'node:fs/promises';
import type { Pool } from 'pg';

export async function applySchema(pool: Pool): Promise<void> {
  for (const name of ['001_phase_b.sql', '002_match_lifecycle.sql']) {
    const migration = await readFile(new URL(`../../migrations/${name}`, import.meta.url), 'utf8');
    await pool.query(migration);
  }
}
