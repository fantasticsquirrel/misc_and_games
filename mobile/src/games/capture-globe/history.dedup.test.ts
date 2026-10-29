import { appendCaptureHistory, type CaptureHistoryLedger } from './history';
import type { CaptureActivityEvent } from './activity';

const empty = (): CaptureHistoryLedger => ({ records: [], watermark: -1, truncated: false });
const deployment = (revision: number, ordinal = 0): CaptureActivityEvent => ({ revision, ordinal,
  event: { type: 'troops.deployed', actorId: 'seat_1', territoryId: 'alaska', troops: 2 } });

test('retained keys are skipped before reparsing public event payloads', () => {
  const ledger = appendCaptureHistory(empty(), [deployment(1)], 1);
  const duplicate = { revision: 1, ordinal: 0, get event(): unknown { throw new Error('duplicate payload was read'); } };
  expect(appendCaptureHistory(ledger, [duplicate], 1)).toEqual(ledger);
});

test('first valid record still wins within a batch and new malformed records are rejected', () => {
  const invalid = { revision: 1, ordinal: 0, event: { type: 'troops.deployed', actorId: 'seat_1', territoryId: 'alaska', troops: -1 } };
  const valid = deployment(1);
  const changed = { ...valid, event: { ...valid.event as object, troops: 99 } };
  expect(appendCaptureHistory(empty(), [invalid, valid, changed, { ...invalid, revision: 2 }], 2))
    .toEqual(appendCaptureHistory(empty(), [valid], 2));
});

test('clear watermark, truncation and chronological turn provenance survive duplicate tails', () => {
  const turn: CaptureActivityEvent = { revision: 2, ordinal: 0, event: { type: 'turn.started', actorId: 'seat_1', turnNumber: 2 } };
  const tail = [deployment(1), turn, deployment(2, 1), deployment(3)];
  const ledger = appendCaptureHistory(empty(), tail, 3, true);
  expect(appendCaptureHistory(ledger, [...tail].reverse(), 3, true)).toEqual(ledger);
  expect(appendCaptureHistory({ records: [], watermark: 3, truncated: false }, tail, 3, true))
    .toEqual({ records: [], watermark: 3, truncated: false });
  const future = appendCaptureHistory(ledger, [...tail, deployment(4)], 3, true);
  expect(future).toEqual(ledger);
});
