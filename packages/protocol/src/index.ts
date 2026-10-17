export const PROTOCOL_VERSION = 2 as const;
export const MAX_COMMAND_BYTES = 16 * 1024;
export const MAX_COMMAND_DEPTH = 12;
export const MAX_COMMAND_VALUES = 256;
export const MAX_ACTION_KEYS = 64;
export const MAX_STRING_BYTES = 4 * 1024;
export const MAX_REVISION = 2_147_483_647;

export type JsonPrimitive = string | number | boolean | null;
export type JsonValue = JsonPrimitive | JsonValue[] | JsonObject;
export interface JsonObject { [key: string]: JsonValue }

/** Actor identity is intentionally absent and must come from authenticated membership. */
export interface GameActionCommand<Action extends JsonObject = JsonObject> {
  readonly protocolVersion: typeof PROTOCOL_VERSION;
  readonly type: 'game.action';
  readonly matchId: string;
  readonly commandId: string;
  readonly expectedRevision: number;
  readonly action: Action & { readonly type: string };
}

export type MatchLifecycleAction =
  | { readonly type: 'resign' }
  | { readonly type: 'draw.offer' }
  | { readonly type: 'draw.accept' }
  | { readonly type: 'draw.decline' }
  | { readonly type: 'rematch.offer'; readonly swapSeats: boolean }
  | { readonly type: 'rematch.accept' }
  | { readonly type: 'rematch.decline' };

/** Match lifecycle commands are generic coordinator intentions, not game-module actions. */
export interface MatchLifecycleCommand {
  readonly protocolVersion: typeof PROTOCOL_VERSION;
  readonly type: 'match.lifecycle';
  readonly matchId: string;
  readonly commandId: string;
  readonly expectedRevision: number;
  readonly action: MatchLifecycleAction;
}

export type ClientCommand = GameActionCommand | MatchLifecycleCommand;

export interface ComputerAdvanceCommand {
  readonly protocolVersion: typeof PROTOCOL_VERSION;
  readonly type: 'match.computers.advance';
  readonly matchId: string;
  readonly commandId: string;
  readonly expectedRevision: number;
}

export type ComputerAdvanceValidationResult =
  | { readonly accepted: true; readonly command: ComputerAdvanceCommand }
  | { readonly accepted: false; readonly error: { readonly code: CommandRejectionCode } };

export interface RoomLeaveCommand {
  readonly protocolVersion: typeof PROTOCOL_VERSION;
  readonly type: 'room.leave';
  readonly roomId: string;
  readonly commandId: string;
}

export type RoomLeaveValidationResult =
  | { readonly accepted: true; readonly command: RoomLeaveCommand }
  | { readonly accepted: false; readonly error: { readonly code: CommandRejectionCode } };

export type CommandRejectionCode =
  | 'invalid-json'
  | 'command-too-large'
  | 'unsupported-version'
  | 'invalid-shape'
  | 'unknown-field'
  | 'invalid-id'
  | 'invalid-revision'
  | 'invalid-action'
  | 'value-too-deep'
  | 'too-many-values'
  | 'string-too-large';

export type CommandValidationResult =
  | { readonly accepted: true; readonly command: ClientCommand }
  | { readonly accepted: false; readonly error: { readonly code: CommandRejectionCode } };

const ENVELOPE_FIELDS = new Set([
  'protocolVersion', 'type', 'matchId', 'commandId', 'expectedRevision', 'action',
]);
const IDENTIFIER = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function reject(code: CommandRejectionCode): { readonly accepted: false; readonly error: { readonly code: CommandRejectionCode } } {
  return { accepted: false, error: { code } };
}

function utf8Bytes(value: string): number {
  let bytes = 0;
  for (const char of value) {
    const point = char.codePointAt(0)!;
    bytes += point <= 0x7f ? 1 : point <= 0x7ff ? 2 : point <= 0xffff ? 3 : 4;
  }
  return bytes;
}

function isObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function inspectJson(value: unknown, depth: number, count: { value: number }): CommandRejectionCode | null {
  count.value += 1;
  if (count.value > MAX_COMMAND_VALUES) return 'too-many-values';
  if (depth > MAX_COMMAND_DEPTH) return 'value-too-deep';
  if (value === null || typeof value === 'boolean') return null;
  if (typeof value === 'string') return utf8Bytes(value) <= MAX_STRING_BYTES ? null : 'string-too-large';
  if (typeof value === 'number') return Number.isFinite(value) ? null : 'invalid-action';
  if (Array.isArray(value)) {
    for (const item of value) {
      const issue = inspectJson(item, depth + 1, count);
      if (issue) return issue;
    }
    return null;
  }
  if (!isObject(value)) return 'invalid-action';
  const keys = Object.keys(value);
  if (keys.length > MAX_ACTION_KEYS) return 'too-many-values';
  for (const key of keys) {
    if (FORBIDDEN_KEYS.has(key) || utf8Bytes(key) > 64) return 'invalid-action';
    const issue = inspectJson(value[key], depth + 1, count);
    if (issue) return issue;
  }
  return null;
}

/**
 * Validates the raw command before it reaches authentication or a game module.
 * Keeping this boundary string-only ensures the byte limit is applied before JSON parsing.
 */
export function parseClientCommand(raw: string): CommandValidationResult {
  if (typeof raw !== 'string') return reject('invalid-json');
  if (utf8Bytes(raw) > MAX_COMMAND_BYTES) return reject('command-too-large');
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return reject('invalid-json');
  }
  if (!isObject(value)) return reject('invalid-shape');
  const keys = Object.keys(value);
  if (keys.some(key => !ENVELOPE_FIELDS.has(key))) return reject('unknown-field');
  if (value.protocolVersion !== PROTOCOL_VERSION) return reject('unsupported-version');
  if (value.type !== 'game.action' && value.type !== 'match.lifecycle') return reject('invalid-shape');
  if (typeof value.matchId !== 'string' || typeof value.commandId !== 'string'
    || !IDENTIFIER.test(value.matchId) || !IDENTIFIER.test(value.commandId)) return reject('invalid-id');
  if (!Number.isSafeInteger(value.expectedRevision) || (value.expectedRevision as number) < 0
    || (value.expectedRevision as number) > MAX_REVISION) return reject('invalid-revision');
  if (!isObject(value.action) || typeof value.action.type !== 'string') {
    return reject('invalid-action');
  }
  const issue = inspectJson(value.action, 0, { value: 0 });
  if (issue) return reject(issue);
  if (value.type === 'match.lifecycle') {
    const action = value.action;
    const lifecycleTypes = new Set([
      'resign', 'draw.offer', 'draw.accept', 'draw.decline',
      'rematch.offer', 'rematch.accept', 'rematch.decline',
    ]);
    if (!lifecycleTypes.has(action.type as string)) return reject('invalid-action');
    const keys = Object.keys(action);
    if (action.type === 'rematch.offer') {
      if (keys.length !== 2 || !keys.includes('swapSeats') || typeof action.swapSeats !== 'boolean') {
        return reject('invalid-action');
      }
    } else if (keys.length !== 1) {
      return reject('invalid-action');
    }
  } else if (!IDENTIFIER.test(value.action.type)) {
    return reject('invalid-action');
  }
  return { accepted: true, command: value as unknown as ClientCommand };
}

export function parseRoomLeaveCommand(raw: string): RoomLeaveValidationResult {
  if (typeof raw !== 'string') return reject('invalid-json');
  if (utf8Bytes(raw) > MAX_COMMAND_BYTES) return reject('command-too-large');
  let value: unknown;
  try { value = JSON.parse(raw); } catch { return reject('invalid-json'); }
  if (!isObject(value)) return reject('invalid-shape');
  const fields = ['protocolVersion', 'type', 'roomId', 'commandId'];
  if (Object.keys(value).length !== fields.length || Object.keys(value).some(key => !fields.includes(key))) {
    return reject('unknown-field');
  }
  if (value.protocolVersion !== PROTOCOL_VERSION) return reject('unsupported-version');
  if (value.type !== 'room.leave') return reject('invalid-shape');
  if (typeof value.roomId !== 'string' || typeof value.commandId !== 'string'
    || !IDENTIFIER.test(value.roomId) || !IDENTIFIER.test(value.commandId)) return reject('invalid-id');
  return { accepted: true, command: value as unknown as RoomLeaveCommand };
}

export function parseComputerAdvanceCommand(raw: string): ComputerAdvanceValidationResult {
  if (typeof raw !== 'string') return reject('invalid-json');
  if (utf8Bytes(raw) > MAX_COMMAND_BYTES) return reject('command-too-large');
  let value: unknown;
  try { value = JSON.parse(raw); } catch { return reject('invalid-json'); }
  if (!isObject(value)) return reject('invalid-shape');
  const fields = ['protocolVersion', 'type', 'matchId', 'commandId', 'expectedRevision'];
  if (Object.keys(value).length !== fields.length || Object.keys(value).some(key => !fields.includes(key))) return reject('unknown-field');
  if (value.protocolVersion !== PROTOCOL_VERSION || value.type !== 'match.computers.advance') return reject('unsupported-version');
  if (typeof value.matchId !== 'string' || typeof value.commandId !== 'string'
    || !IDENTIFIER.test(value.matchId) || !IDENTIFIER.test(value.commandId)) return reject('invalid-id');
  if (!Number.isSafeInteger(value.expectedRevision) || Number(value.expectedRevision) < 0
    || Number(value.expectedRevision) > MAX_REVISION) return reject('invalid-revision');
  return { accepted: true, command: value as unknown as ComputerAdvanceCommand };
}
