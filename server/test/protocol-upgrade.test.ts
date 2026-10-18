import assert from 'node:assert/strict';
import test from 'node:test';
import type { ClientCommand, ComputerAdvanceCommand } from '@little-game-hub/protocol';
import type { Pool } from 'pg';
import { MatchCoordinator } from '../src/coordinator.js';
import { IdentityService } from '../src/identity.js';
import { createProductionRegistry } from '../src/modules.js';
import { createSecretHasher } from '../src/security.js';

for (const protocolVersion of [1, 2]) test(`protocol${protocolVersion} coordinator mutations reject before opening a transaction or creating a receipt`, async () => {
  let connections = 0;
  const pool = { connect: async () => { connections += 1; throw new Error('Must not reach a transaction'); } } as unknown as Pool;
  const hasher = createSecretHasher(Buffer.alloc(32, 7));
  const coordinator = new MatchCoordinator(pool, new IdentityService(pool, hasher), createProductionRegistry(), hasher);
  const legacy = { protocolVersion, type: 'game.action', matchId: 'match_01', commandId: 'old_01', expectedRevision: 0,
    action: { type: 'begin-deploy' } };
  await assert.rejects(coordinator.executeAction('unused', legacy as unknown as ClientCommand), { code: 'unsupported-protocol-version' });
  await assert.rejects(coordinator.executeAction('unused', { ...legacy, type: 'match.lifecycle', action: { type: 'draw.offer' } } as unknown as ClientCommand),
    { code: 'unsupported-protocol-version' });
  const { action: _action, ...envelope } = legacy;
  await assert.rejects(coordinator.advanceComputers('unused', { ...envelope, type: 'match.computers.advance' } as unknown as ComputerAdvanceCommand),
    { code: 'unsupported-protocol-version' });
  assert.equal(connections, 0);
});
