import { accepted, isActorEligible, rejected, type GamePhase, type GameViewer } from './index';

test('a phase can expose simultaneous eligible and still-pending actors', () => {
  const phase: GamePhase<'trade-responses', 'north' | 'south' | 'west'> = {
    id: 'trade-responses',
    eligibleActors: ['south', 'west'],
    pendingActors: ['west'],
  };
  expect(isActorEligible(phase, 'south')).toBe(true);
  expect(isActorEligible(phase, 'north')).toBe(false);
  expect(phase.pendingActors).toEqual(['west']);
});

test('accepted and rejected actions are explicit disjoint contracts', () => {
  expect(accepted({ revision: 2 }, [{ type: 'moved' }])).toEqual({
    accepted: true,
    state: { revision: 2 },
    events: [{ type: 'moved' }],
    scheduled: [],
  });
  const result = rejected('not-eligible', 'Wait for the response window');
  expect(result).toEqual({
    accepted: false,
    rejection: { code: 'not-eligible', message: 'Wait for the response window' },
  });
  expect(result).not.toHaveProperty('state');
});

test('viewer-specific projections can redact state and suppress private events', () => {
  const hands = { north: ['ore'], south: ['grain'] } as const;
  const project = (viewer: GameViewer<'north' | 'south'>) => viewer.kind === 'actor'
    ? { hand: hands[viewer.actorId], totals: { north: 1, south: 1 } }
    : { hand: [], totals: { north: 1, south: 1 } };
  const projectPrivateEvent = (owner: 'north' | 'south', viewer: GameViewer<'north' | 'south'>) =>
    viewer.kind === 'actor' && viewer.actorId === owner ? { type: 'card-drawn' } : null;

  expect(project({ kind: 'actor', actorId: 'north' }).hand).toEqual(['ore']);
  expect(project({ kind: 'spectator' }).hand).toEqual([]);
  expect(projectPrivateEvent('north', { kind: 'actor', actorId: 'south' })).toBeNull();
});
