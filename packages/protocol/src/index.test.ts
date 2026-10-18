import {
  MAX_COMMAND_BYTES, MAX_COMMAND_DEPTH, MAX_COMMAND_VALUES, PROTOCOL_VERSION, parseClientCommand,
  parseComputerAdvanceCommand, parseRoomLeaveCommand,
} from './index';

const valid = (action: unknown = { type: 'move', from: 'e2', to: 'e4' }) => JSON.stringify({
  protocolVersion: PROTOCOL_VERSION,
  type: 'game.action',
  matchId: 'match_01',
  commandId: 'command_01',
  expectedRevision: 12,
  action,
});

test('accepts the minimal versioned action command without client actor authority', () => {
  const result = parseClientCommand(valid());
  expect(result).toEqual({ accepted: true, command: JSON.parse(valid()) });
  if (result.accepted) expect(result.command).not.toHaveProperty('actorId');
});

test.each([
  { type: 'resign' },
  { type: 'draw.offer' },
  { type: 'draw.accept' },
  { type: 'draw.decline' },
  { type: 'rematch.offer', swapSeats: false },
  { type: 'rematch.offer', swapSeats: true },
  { type: 'rematch.accept' },
  { type: 'rematch.decline' },
])('accepts bounded generic lifecycle action $type', action => {
  const raw = JSON.stringify({
    ...JSON.parse(valid()),
    type: 'match.lifecycle',
    action,
  });
  expect(parseClientCommand(raw)).toEqual({ accepted: true, command: JSON.parse(raw) });
});

test.each([
  { type: 'rematch.offer' },
  { type: 'rematch.offer', swapSeats: 'yes' },
  { type: 'draw.accept', actorId: 'seat_1' },
  { type: 'unknown.lifecycle' },
])('rejects malformed lifecycle action %#', action => {
  const raw = JSON.stringify({ ...JSON.parse(valid()), type: 'match.lifecycle', action });
  expect(parseClientCommand(raw)).toEqual({ accepted: false, error: { code: 'invalid-action' } });
});

test.each([
  ['client actor claim', {...JSON.parse(valid()), actorId: 'white'}, 'unknown-field'],
  ['unsupported protocol', {...JSON.parse(valid()), protocolVersion: PROTOCOL_VERSION + 1}, 'unsupported-version'],
  ['negative revision', {...JSON.parse(valid()), expectedRevision: -1}, 'invalid-revision'],
  ['unbounded revision', {...JSON.parse(valid()), expectedRevision: 2_147_483_648}, 'invalid-revision'],
  ['unknown command', {...JSON.parse(valid()), type: 'room.delete'}, 'invalid-shape'],
  ['bad command id', {...JSON.parse(valid()), commandId: '../other'}, 'invalid-id'],
  ['missing action type', {...JSON.parse(valid()), action: {from: 'e2'}}, 'invalid-action'],
  ['dotted game action type', {...JSON.parse(valid()), action: {type: 'move.now'}}, 'invalid-action'],
] as const)('rejects %s', (_name, input, code) => {
  expect(parseClientCommand(JSON.stringify(input))).toEqual({ accepted: false, error: { code } });
});

test('rejects malformed and oversized input before returning a command', () => {
  expect(parseClientCommand('{')).toEqual({ accepted: false, error: { code: 'invalid-json' } });
  expect(parseClientCommand(' '.repeat(MAX_COMMAND_BYTES + 1))).toEqual({
    accepted: false,
    error: { code: 'command-too-large' },
  });
});

test('bounds action depth, value count, strings and prototype-sensitive keys', () => {
  let deep: Record<string, unknown> = { type: 'move' };
  for (let index = 0; index <= MAX_COMMAND_DEPTH; index += 1) deep = { type: 'move', nested: deep };
  expect(parseClientCommand(valid(deep))).toEqual({ accepted: false, error: { code: 'value-too-deep' } });

  const values = Array.from({length: MAX_COMMAND_VALUES}, () => 0);
  expect(parseClientCommand(valid({type: 'move', values}))).toEqual({
    accepted: false,
    error: { code: 'too-many-values' },
  });
  expect(parseClientCommand(valid({type: 'move', note: 'é'.repeat(2_049)}))).toEqual({
    accepted: false,
    error: { code: 'string-too-large' },
  });
  expect(parseClientCommand(valid(JSON.parse('{"type":"move","__proto__":{"polluted":true}}')))).toEqual({
    accepted: false,
    error: { code: 'invalid-action' },
  });
});

test('validates a bounded actor-free room leave command', () => {
  const command = { protocolVersion: PROTOCOL_VERSION, type: 'room.leave', roomId: 'room_01', commandId: 'leave_01' };
  expect(parseRoomLeaveCommand(JSON.stringify(command))).toEqual({ accepted: true, command });
  expect(parseRoomLeaveCommand(JSON.stringify({ ...command, playerId: 'forged' }))).toEqual({
    accepted: false, error: { code: 'unknown-field' },
  });
  expect(parseRoomLeaveCommand(JSON.stringify({ ...command, commandId: '../retry' }))).toEqual({
    accepted: false, error: { code: 'invalid-id' },
  });
});

test('validates receipt-scoped explicit computer advancement without accepting extra authority', () => {
  const command = {
    protocolVersion: PROTOCOL_VERSION, type: 'match.computers.advance', matchId: 'match_01',
    commandId: 'computer_01', expectedRevision: 7,
  };
  expect(parseComputerAdvanceCommand(JSON.stringify(command))).toEqual({ accepted: true, command });
  expect(parseComputerAdvanceCommand(JSON.stringify({ ...command, actorId: 'seat_2' }))).toEqual({
    accepted: false, error: { code: 'unknown-field' },
  });
  expect(parseComputerAdvanceCommand(JSON.stringify({ ...command, expectedRevision: -1 }))).toEqual({
    accepted: false, error: { code: 'invalid-revision' },
  });
});

test.each([1, 2])('rejects protocol%s mutation envelopes at the paired-upgrade boundary', protocolVersion => {
  const legacy = { ...JSON.parse(valid()), protocolVersion };
  const unsupported = { accepted: false, error: { code: 'unsupported-version' } };
  expect(parseClientCommand(JSON.stringify(legacy))).toEqual(unsupported);
  expect(parseClientCommand(JSON.stringify({ ...legacy, type: 'match.lifecycle', action: { type: 'draw.offer' } }))).toEqual(unsupported);
  expect(parseComputerAdvanceCommand(JSON.stringify({ protocolVersion, type: 'match.computers.advance',
    matchId: 'match_01', commandId: 'computer_01', expectedRevision: 0 }))).toEqual(unsupported);
  expect(parseRoomLeaveCommand(JSON.stringify({ protocolVersion, type: 'room.leave',
    roomId: 'room_01', commandId: 'leave_01' }))).toEqual(unsupported);
});
