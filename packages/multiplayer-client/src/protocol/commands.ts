import { ClientError } from '../errors.js';
import { APP_PROTOCOL_VERSION } from './server.js';
import { type Json, record, revision } from './wire.js';

export type LifecycleActionType = 'resign' | 'draw.offer' | 'draw.accept' | 'draw.decline' | 'rematch.offer' | 'rematch.accept' | 'rematch.decline';

export type LifecycleAction = {
  readonly type: Exclude<LifecycleActionType, 'rematch.offer'>;
} | {
  readonly type: 'rematch.offer';
  readonly swapSeats: boolean;
};

export interface PendingCommand {
  readonly commandId: string;
  readonly commandType: 'game.action' | 'match.lifecycle' | 'match.computers.advance';
  readonly matchId: string;
  readonly expectedRevision: number;
  readonly action: {
    readonly type: string;
    readonly [key: string]: Json;
  };
  readonly state: 'sending' | 'uncertain' | 'reconciling';
}

export const LIFECYCLE_ACTIONS: readonly LifecycleActionType[] = [
  'resign', 'draw.offer', 'draw.accept', 'draw.decline',
  'rematch.offer', 'rematch.accept', 'rematch.decline',
];

export function commandRequest(pending: PendingCommand) {
  const path = pending.commandType === 'game.action' ? 'actions'
    : pending.commandType === 'match.lifecycle' ? 'commands' : 'computers/advance';
  const envelope = {
    protocolVersion: APP_PROTOCOL_VERSION, type: pending.commandType, matchId: pending.matchId,
    commandId: pending.commandId, expectedRevision: pending.expectedRevision,
  };
  return {
    path: `/v1/matches/${pending.matchId}/${path}`,
    body: pending.commandType === 'match.computers.advance' ? envelope : { ...envelope, action: pending.action },
  };
}

export function parseCommandReceipt(body: unknown, pending: PendingCommand) {
  if (!record(body) || body.commandId !== pending.commandId || !['accepted', 'rejected'].includes(String(body.status))) {
    throw new ClientError('invalid-command-response');
  }
  if (pending.commandType === 'match.computers.advance' && body.status === 'accepted'
    && (!Number.isInteger(body.actions) || Number(body.actions) < 1 || Number(body.actions) > 64 || typeof body.complete !== 'boolean')) {
    throw new ClientError('invalid-command-response');
  }
  const minimumRevision = body.status === 'accepted' && revision(body.revision) ? body.revision
    : body.status === 'rejected' && revision(body.currentRevision) ? body.currentRevision : null;
  if (minimumRevision === null) throw new ClientError('invalid-command-response');
  // Every connected human may drive bounded computer work. A newer revision
  // means another client won that race, not that a player's move failed.
  // Keep the pending command until the authoritative read confirms that revision.
  const computerRevisionRace = pending.commandType === 'match.computers.advance'
    && body.status === 'rejected' && body.code === 'revision-conflict'
    && minimumRevision > pending.expectedRevision;
  const notice = computerRevisionRace ? null
    : body.status !== 'accepted' ? 'The server refused that request. Restoring the current match.'
    : pending.commandType === 'game.action' ? 'Move confirmed.'
    : pending.commandType === 'match.lifecycle' ? 'Match decision confirmed.' : 'Computer work confirmed.';
  const rejectionNotice = computerRevisionRace ? null : body.status !== 'rejected' ? undefined : body.gameCode === 'state-limit-reached' || body.reason === 'state-limit-reached'
    ? 'This move exceeds the game’s safe troop or turn limit. Try a smaller move or start a new game.'
    : body.gameCode === 'initial-setup-in-progress' || body.reason === 'initial-setup-in-progress'
      ? 'Finish territory selection and starting troop placement before resigning. You can leave this screen and resume later.'
      : 'The server refused that request. The current match has been restored.';
  return { minimumRevision, notice, rejectionNotice };
}
