export type ErrorCode =
  | 'authentication-required'
  | 'session-expired'
  | 'session-revoked'
  | 'device-revoked'
  | 'invalid-pairing-code'
  | 'pairing-code-expired'
  | 'pairing-code-consumed'
  | 'invalid-pairing-request'
  | 'pairing-request-not-approved'
  | 'pairing-request-completed'
  | 'invalid-room-code'
  | 'room-code-expired'
  | 'room-code-unavailable'
  | 'room-not-found'
  | 'room-not-joinable'
  | 'room-capacity-reached'
  | 'membership-required'
  | 'membership-mode-conflict'
  | 'viewer-read-only'
  | 'seat-out-of-range'
  | 'seat-occupied'
  | 'already-seated'
  | 'seat-required'
  | 'host-required'
  | 'players-not-ready'
  | 'computer-seats-not-supported'
  | 'active-match-requires-resign'
  | 'game-not-supported'
  | 'game-update-required'
  | 'invalid-game-settings'
  | 'match-not-found'
  | 'rematch-unavailable'
  | 'match-membership-required'
  | 'match-membership-revoked'
  | 'spectating-forbidden'
  | 'match-not-active'
  | 'revision-conflict'
  | 'command-id-reused'
  | 'game-action-rejected'
  | 'invalid-revision'
  | 'rate-limited'
  | 'invalid-request'
  | 'unsupported-protocol-version'
  | 'origin-forbidden'
  | 'database-unavailable';

export class DomainError extends Error {
  constructor(
    readonly code: ErrorCode,
    readonly status: number,
    message = code,
  ) {
    super(message);
    this.name = 'DomainError';
  }
}

export function isDomainError(error: unknown): error is DomainError {
  return error instanceof DomainError;
}
