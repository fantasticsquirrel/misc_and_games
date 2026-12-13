import { ClientError, publicMessage } from './errors.js';
import { parsePendingJournal, pendingJournalEntry } from './pendingJournal.js';
import type { PendingCommandJournalScope, PendingCommandStore } from './pendingStore.js';
import { capturePath, supportsRoomSettings } from './protocol/captureSupport.js';
import { commandRequest, parseCommandReceipt, type LifecycleAction, type PendingCommand } from './protocol/commands.js';
import {
  cursorPath, parseDiscovery, type DiscoveryCursor, type DiscoveryPath, type ResumableMatch, type ResumableRoom,
} from './protocol/discovery.js';
import { parseMatch, type MatchView } from './protocol/match.js';
import {
  pairingNames, parseCredentials, parsePairingRequest, publicPairingRequest,
  type CredentialVault, type PairingRequestView, type PendingPairingRequest, type StoredCredentials,
} from './protocol/pairing.js';
import {
  checkedRoomCode, checkedRoomSettings, parseCreatedRoom, parseRoom, parseStartedMatchId, validateLeaveRoom, type RoomView,
} from './protocol/rooms.js';
import {
  APP_PROTOCOL_VERSION, checkedConnection, parseServerIdentity, requireSupported,
  type ServerConnection, type ServerIdentity, type SupportedGameId,
} from './protocol/server.js';
import { responseBody, UUID, type Json, type RequestTransport, type TransportResponse } from './protocol/wire.js';

export interface ClientSnapshot {
  readonly stage: 'setup' | 'connecting' | 'pairing-required' | 'pairing-pending' | 'home' | 'lobby' | 'match';
  readonly connectivity: 'offline' | 'connecting' | 'connected' | 'reconnecting' | 'paused';
  readonly connection: ServerConnection | null;
  readonly gameId: SupportedGameId | null;
  readonly server: ServerIdentity | null;
  readonly identity: {
    readonly playerId: string;
    readonly displayName: string;
  } | null;
  readonly matches: readonly ResumableMatch[];
  readonly matchesNextCursor: DiscoveryCursor | null;
  readonly rooms: readonly ResumableRoom[];
  readonly roomsNextCursor: DiscoveryCursor | null;
  readonly room: RoomView | null;
  readonly roomCode: string | null;
  readonly match: MatchView | null;
  readonly pairingRequest: PairingRequestView | null;
  readonly pending: PendingCommand | null;
  readonly notice: string | null;
  readonly error: string | null;
}

const INITIAL: ClientSnapshot = {
  stage: 'setup',
  connectivity: 'offline',
  connection: null,
  gameId: null,
  server: null,
  identity: null,
  matches: [],
  matchesNextCursor: null,
  rooms: [],
  roomsNextCursor: null,
  room: null,
  roomCode: null,
  match: null,
  pairingRequest: null,
  pending: null,
  notice: null,
  error: null
};

interface OperationContext {
  readonly generation: number;
  readonly transport: RequestTransport;
  readonly connection: ServerConnection;
  serverId: string | null;
  vaultKey: string | null;
  credentials: StoredCredentials | null;
}

// All mutable connection, cancellation, polling and command ownership lives here.
// Protocol modules only validate or construct data; they never publish or send.
export class LanMultiplayerClient {
  #snapshot: ClientSnapshot = INITIAL;
  #listeners = new Set<() => void>();
  #context: OperationContext | null = null;
  #generation = 0;
  #navigation = 0;
  #pollTimer: ReturnType<typeof setTimeout> | null = null;
  #pollOwner: symbol | null = null;
  #roomRead = 0;
  #recovery: { context: OperationContext; navigation: number; promise: Promise<void> } | null = null;
  #approval: {context: OperationContext; navigation: number; request: PendingPairingRequest | null; issuedCredential: {key: string; credential: string} | null; busy: boolean} | null = null;
  #approvalTimer: ReturnType<typeof setTimeout> | null = null;
  #approvalExpiryTimer: ReturnType<typeof setTimeout> | null = null;
  readonly #abandonedCredentials = new Set<string>();
  #paused = false;
  #authenticationRequired = false;
  #pendingByMatch = new Map<string, PendingCommand>();
  #pendingLeaveByRoom = new Map<string, string>();
  #deliveryOwners = new Map<string, symbol>();
  constructor(readonly createTransport: (connection: ServerConnection) => RequestTransport, readonly vault: CredentialVault,
    readonly commandId: () => string = () => { const randomUUID = globalThis.crypto?.randomUUID?.bind(globalThis.crypto); return `cmd_${randomUUID ? randomUUID().replaceAll('-', '_') : `${Date.now()}_${Math.random().toString(36).slice(2)}`}`; }, readonly pollMs = 2_500,
    readonly pendingStore: PendingCommandStore | null = null) {}
  getSnapshot = (): ClientSnapshot => this.#snapshot;
  subscribe = (listener: () => void): (() => void) => { this.#listeners.add(listener); return () => this.#listeners.delete(listener); };
  #nextNavigation(): number { this.#discardApproval(); this.#pollOwner = null; this.#recovery = null; this.#roomRead += 1; this.#stopPolling(); return ++this.#navigation; }
  #publish(patch: Partial<ClientSnapshot>): void { this.#snapshot = { ...this.#snapshot, ...patch }; this.#listeners.forEach(listener => listener()); }
  #assert(context: OperationContext, allowPaused = false): void { if (this.#context !== context || context.generation !== this.#generation || (!allowPaused && this.#paused)) throw new ClientError('stale-operation'); }
  #pendingScope(context: OperationContext): PendingCommandJournalScope {
    if (!context.serverId || !context.credentials) throw new ClientError('stale-operation');
    return {
      serverId: context.serverId, certificatePin: context.connection.certificatePin,
      endpointHost: context.connection.host, endpointPort: context.connection.port,
      playerId: context.credentials.playerId,
    };
  }
  async #restorePending(context: OperationContext, gameId: SupportedGameId): Promise<void> {
    if (!this.pendingStore) return;
    const scope = this.#pendingScope(context);
    let values: readonly unknown[];
    try { values = await this.pendingStore.load(scope); }
    catch { throw new ClientError('pending-command-storage-unavailable'); }
    this.#assert(context);
    const restored = parsePendingJournal(values, scope, gameId);
    for (const [matchId, pending] of this.#pendingByMatch) if (pending.state !== 'uncertain') {
      this.#pendingByMatch.set(matchId, { ...pending, state: 'uncertain' });
    }
    for (const [matchId, pending] of restored) this.#pendingByMatch.set(matchId, pending);
  }
  async #removePending(context: OperationContext, pending: PendingCommand): Promise<boolean> {
    if (this.pendingStore) {
      try { await this.pendingStore.remove(this.#pendingScope(context), pending.matchId, pending.commandId); }
      catch {
        const uncertain = { ...pending, state: 'uncertain' as const };
        this.#pendingByMatch.set(pending.matchId, uncertain);
        return false;
      }
      this.#assert(context);
    }
    this.#pendingByMatch.delete(pending.matchId);
    return true;
  }
  #assertView(context: OperationContext, navigation: number, stage?: ClientSnapshot['stage'], id?: string): void {
    this.#assert(context);
    if (navigation !== this.#navigation || (stage && this.#snapshot.stage !== stage) || (stage === 'match' && id && this.#snapshot.match?.matchId !== id)
      || (stage === 'lobby' && id && this.#snapshot.room?.id !== id)) throw new ClientError('stale-operation');
  }
  #reportFailure(context: OperationContext, navigation: number, error: unknown): boolean {
    if (error instanceof ClientError && error.code === 'stale-operation') return false;
    try {
      this.#assertView(context, navigation);
      const rejectedRequest = error instanceof ClientError && error.status >= 400 && error.status < 500 && error.status !== 401 && error.status !== 429;
      this.#publish({ connectivity: rejectedRequest ? 'connected' : 'reconnecting', error: publicMessage(error) }); return true;
    } catch { return false; }
  }
  async #viewerAccessEnded(context: OperationContext, navigation: number, error: unknown, requestedRoomId?: string): Promise<boolean> {
    if (!(error instanceof ClientError) || ![403, 404].includes(error.status)
      || !['membership-required', 'match-membership-required', 'match-membership-revoked', 'room-not-found', 'match-not-found'].includes(error.code)) return false;
    try { this.#assertView(context, navigation); } catch { return false; }
    const roomId = requestedRoomId ?? this.#snapshot.room?.id ?? this.#snapshot.match?.roomId;
    if (!roomId) return false;
    const member = this.#snapshot.room?.id === roomId ? this.#snapshot.room.members.find(item => item.playerId === context.credentials?.playerId) : null;
    if (member?.role !== 'viewer' && !this.#snapshot.rooms.some(room => room.roomId === roomId && room.role === 'viewer')) return false;
    const notice = 'Your viewing access to this room has ended. Ask the host for a new room code to watch another game.';
    const next = this.#nextNavigation();
    this.#publish({ stage: 'home', room: null, roomCode: null, match: null, pending: null,
      rooms: this.#snapshot.rooms.filter(room => room.roomId !== roomId), connectivity: 'connected', error: null, notice });
    try {
      await this.#refreshMatches(context, next, 'home');
      this.#assertView(context, next, 'home'); this.#publish({ notice });
    } catch (refreshError) { this.#reportFailure(context, next, refreshError); }
    finally { if (this.#context === context && this.#navigation === next) this.#schedulePoll(); }
    return true;
  }
  async #requestOnce(context: OperationContext, method: 'GET' | 'POST' | 'PUT', path: string, body: unknown, token?: string): Promise<TransportResponse> {
    this.#assert(context);
    path = capturePath(path, this.#snapshot.gameId, this.#snapshot.server);
    const response = await context.transport.request({ method, path, ...(body === undefined ? {} : { body }), ...(token ? { token } : {}) });
    this.#assert(context); return response;
  }
  async #resumeCredentials(context: OperationContext, previous: StoredCredentials): Promise<StoredCredentials> {
    this.#assert(context); const vaultKey = context.vaultKey; if (!vaultKey) throw new ClientError('authentication-required', 401);
    let response: TransportResponse;
    try { response = await this.#requestOnce(context, 'POST', '/v1/sessions/resume', { deviceCredential: previous.deviceCredential }); responseBody(response); }
    catch (error) { if (this.#context === context && error instanceof ClientError && error.status === 401) this.#authenticationRequired = true; throw error; }
    const next = parseCredentials(response.body);
    if (next.deviceCredential !== previous.deviceCredential || next.playerId !== previous.playerId) throw new ClientError('invalid-identity-response');
    this.#assert(context); await this.vault.save(vaultKey, next); this.#assert(context);
    context.credentials = next; this.#authenticationRequired = false; this.#publish({ identity: { playerId: next.playerId, displayName: next.displayName } }); return next;
  }
  async #raw(context: OperationContext, method: 'GET' | 'POST' | 'PUT', path: string, body?: unknown, authenticated = true, authorize?: () => void): Promise<unknown> {
    this.#assert(context); authorize?.(); const credentials = authenticated ? context.credentials : null;
    const first = await this.#requestOnce(context, method, path, body, credentials?.sessionToken);
    if (first.status !== 401 || !authenticated || !credentials) return responseBody(first);
    const resumed = await this.#resumeCredentials(context, credentials); this.#assert(context); authorize?.();
    return responseBody(await this.#requestOnce(context, method, path, body, resumed.sessionToken));
  }
  async #pair(context: OperationContext, pairingCode: string, deviceLabel: string): Promise<void> {
    this.#assert(context); const vaultKey = context.vaultKey; if (!vaultKey) throw new ClientError('network-unavailable');
    const next = parseCredentials(await this.#raw(context, 'POST', '/v1/pairings/redeem', { pairingCode, deviceLabel }, false));
    this.#assert(context); await this.vault.save(vaultKey, next); this.#assert(context);
    context.credentials = next; this.#authenticationRequired = false; this.#publish({ identity: { playerId: next.playerId, displayName: next.displayName }, error: null });
  }
  async connect(connection: ServerConnection, gameId: SupportedGameId, pairingCode?: string, deviceLabel = 'Android device', expectedServerId?: string): Promise<void> {
    this.#stopPolling(); this.#context?.transport.cancelAll(); this.#context = null; this.#pendingByMatch.clear(); this.#pendingLeaveByRoom.clear(); this.#deliveryOwners.clear(); this.#recovery = null; this.#authenticationRequired = false; this.#paused = false;
    const generation = ++this.#generation, navigation = this.#nextNavigation();
    this.#publish({ ...INITIAL, stage: 'connecting', connectivity: 'connecting', gameId });
    let context: OperationContext | null = null;
    try {
      const selected = checkedConnection(connection);
      context = { generation, transport: this.createTransport(selected), connection: selected, serverId: null, vaultKey: null, credentials: null }; this.#context = context; this.#publish({ connection: selected });
      const identity = parseServerIdentity(await this.#raw(context, 'GET', '/v1/server', undefined, false), selected.certificatePin);
      if (expectedServerId && identity.serverId !== expectedServerId) throw new ClientError('saved-server-identity-mismatch');
      requireSupported(identity, gameId);
      this.#assertView(context, navigation, 'connecting');
      // A verified TLS key/server identity owns credentials; a DHCP address is
      // only a connection hint. Identity negotiation above must precede every
      // vault read so a new pin cannot solicit another host's credential.
      const vaultKey = `server-v2|${identity.serverId}|${identity.certificatePin}`;
      const legacyKey = `${selected.host}:${selected.port}|${identity.serverId}|${identity.certificatePin}`;
      context.serverId = identity.serverId; context.vaultKey = vaultKey;
      let storedKey = vaultKey;
      let storedValue = await this.vault.load(vaultKey); this.#assertView(context, navigation, 'connecting');
      if (!storedValue) {
        storedKey = legacyKey;
        storedValue = await this.vault.load(legacyKey); this.#assertView(context, navigation, 'connecting');
      }
      const stored = storedValue ? parseCredentials(storedValue) : null;
      if (stored) {
        const blockedKey = [vaultKey, storedKey].find(key => this.#abandonedCredentials.has(`${key}\0${stored.deviceCredential}`));
        if (blockedKey) {
          if (this.vault.removeIfMatches) {
            try { await this.vault.removeIfMatches(storedKey, stored.deviceCredential); this.#abandonedCredentials.delete(`${blockedKey}\0${stored.deviceCredential}`); }
            catch { /* Keep this exact identity blocked in this running client. */ }
          }
          throw new ClientError('pairing-cleanup-unconfirmed');
        }
        context.credentials = stored;
        try {
          // Resume authenticates the legacy credential and durably saves the
          // refreshed session under the stable key before any legacy removal.
          await this.#resumeCredentials(context, stored);
          this.#assertView(context, navigation, 'connecting');
          if (storedKey !== vaultKey && this.vault.removeIfMatches) {
            try { await this.vault.removeIfMatches(storedKey, stored.deviceCredential); }
            catch { /* The authenticated stable copy is saved; retain the legacy copy if cleanup cannot be confirmed. */ }
            this.#assertView(context, navigation, 'connecting');
          }
        } catch (error) {
          if (!(error instanceof ClientError) || error.status !== 401) throw error;
          this.#assert(context);
          // Never delete a newer credential written by a concurrent operation.
          // A vault without compare/remove retains the rejected old copy; a
          // successful explicit pairing will supersede it under the stable key.
          if (this.vault.removeIfMatches) await this.vault.removeIfMatches(storedKey, stored.deviceCredential);
          this.#assert(context); context.credentials = null; this.#authenticationRequired = false;
        }
      }
      this.#assertView(context, navigation, 'connecting'); this.#publish({ server: identity });
      if (!context.credentials) {
        if (!pairingCode?.trim()) { this.#publish({ stage: 'pairing-required', connectivity: 'connected', error: identity.pairingApproval ? 'Request approval on the host, or enter a fresh one-time pairing code.' : publicMessage(new ClientError('pairing-required')) }); return; }
        await this.#pair(context, pairingCode, deviceLabel);
      }
      this.#assert(context); await this.#refreshMatches(context, navigation, 'connecting');
      try { await this.#restorePending(context, gameId); }
      catch (journalError) {
        this.#assertView(context, navigation, 'home');
        this.#publish({ error: publicMessage(journalError) });
      }
    } catch (error) {
      const ownsGeneration = generation === this.#generation && ((context === null && this.#context === null) || this.#context === context);
      if (ownsGeneration && !(error instanceof ClientError && error.code === 'stale-operation')) this.#publish({ stage: 'setup', connectivity: 'offline', error: publicMessage(error) });
      if (!(error instanceof ClientError && error.code === 'stale-operation')) throw error;
    }
  }
  #stopApprovalTimer(): void { if (this.#approvalTimer) clearTimeout(this.#approvalTimer); this.#approvalTimer = null; }
  #cancelApprovalOnServer(context: OperationContext, request: PendingPairingRequest): void {
    // Deliberately bypass operation-view assertions only for best-effort cancellation.
    // No secret in paths, query strings, diagnostics, or persistent storage.
    let cancellation: RequestTransport;
    try { cancellation = this.createTransport(context.connection); } catch { return; }
    void Promise.resolve().then(() => cancellation.request({method: 'POST', path: '/v1/pairing-requests/cancel', body: {requestId: request.requestId, requestProof: request.requestProof}})).catch(() => undefined).finally(() => { try { cancellation.cancelAll(); } catch { /* Best effort only. */ } });
  }
  #finishApproval(): void { this.#stopApprovalTimer(); if (this.#approvalExpiryTimer) clearTimeout(this.#approvalExpiryTimer); this.#approvalExpiryTimer = null; this.#approval = null; }
  #blockAbandonedCredential(key: string, credential: string): void {
    // New requests stop at the bound; never evict a blocked exact credential or block another host.
    this.#abandonedCredentials.add(`${key}\0${credential}`);
  }
  #warnUnconfirmedCleanup(context: OperationContext): void {
    const current = this.#snapshot.connection;
    if (!current || current.host !== context.connection.host || current.port !== context.connection.port || current.certificatePin !== context.connection.certificatePin || this.#snapshot.identity) return;
    const warning = 'Device-storage cleanup could not be confirmed. Ask the host operator to review the previously approved device before trying again. That exact credential is blocked in this running app.';
    if (!this.#snapshot.notice?.includes(warning)) this.#publish({notice: this.#snapshot.notice ? `${this.#snapshot.notice} ${warning}` : warning});
  }
  #discardApproval(): void {
    const previous = this.#approval; if (previous?.issuedCredential) this.#blockAbandonedCredential(previous.issuedCredential.key, previous.issuedCredential.credential); this.#finishApproval();
    if (previous?.request) this.#cancelApprovalOnServer(previous.context, previous.request);
  }
  cancelPairingRequest(): void {
    if (!this.#approval && this.#snapshot.stage !== 'pairing-pending') return;
    this.#nextNavigation(); this.#context?.transport.cancelAll();
    this.#publish({stage: this.#context ? 'pairing-required' : 'setup', pairingRequest: null, error: null, notice: 'Approval was stopped here and cleanup is being attempted. If the host already approved, ask the host operator to review this device before requesting again.'});
  }
  async requestPairingApproval(displayName: string, deviceLabel = 'Android device'): Promise<void> {
    const context = this.#context;
    if (!context || context.credentials || this.#snapshot.stage !== 'pairing-required' || this.#approval) return;
    const navigation = this.#navigation;
    try {
      this.#assertView(context, navigation, 'pairing-required');
      if (!this.#snapshot.server?.pairingApproval) throw new ClientError('pairing-approval-unavailable');
      if (!this.vault.removeIfMatches) throw new ClientError('pairing-storage-unavailable');
      if (this.#abandonedCredentials.size >= 64) throw new ClientError('pairing-cleanup-unconfirmed');
      const { name, label } = pairingNames(displayName, deviceLabel);
      const pending = {context, navigation, request: null as PendingPairingRequest | null, issuedCredential: null as {key: string; credential: string} | null, busy: true};
      this.#approval = pending; this.#publish({stage: 'pairing-pending', pairingRequest: null, error: null, notice: null});
      // Read a late creation response so an abandoned request can be cancelled.
      const response = await context.transport.request({method: 'POST', path: '/v1/pairing-requests', body: {displayName: name, deviceLabel: label}});
      const request = parsePairingRequest(responseBody(response), true);
      if (this.#approval !== pending || this.#paused || this.#context !== context || this.#navigation !== navigation) { this.#cancelApprovalOnServer(context, request); return; }
      pending.request = request;
      const remaining = Date.parse(request.expiresAt) - Date.now();
      if (request.displayName !== name || request.deviceLabel !== label || remaining <= 0 || remaining > 15 * 60_000) throw new ClientError('invalid-pairing-request-response');
      this.#approvalExpiryTimer = setTimeout(() => {
        if (this.#approval !== pending) return;
        this.#discardApproval(); this.#publish({stage: 'pairing-required', pairingRequest: null, error: publicMessage(new ClientError('invalid-pairing-request'))});
      }, remaining);
      pending.busy = false; this.#publish({pairingRequest: publicPairingRequest(request), connectivity: 'connected'}); this.#scheduleApprovalPoll();
    } catch (error) {
      if (this.#context !== context || this.#navigation !== navigation || this.#paused) return;
      this.#discardApproval(); this.#publish({stage: 'pairing-required', pairingRequest: null, error: publicMessage(error)}); throw error;
    }
  }
  #scheduleApprovalPoll(): void {
    this.#stopApprovalTimer(); const pending = this.#approval;
    if (!pending?.request || pending.busy || this.#paused) return;
    const remaining = Date.parse(pending.request.expiresAt) - Date.now();
    if (remaining <= 0) { this.#discardApproval(); this.#publish({stage: 'pairing-required', pairingRequest: null, error: publicMessage(new ClientError('invalid-pairing-request'))}); return; }
    const interval = Math.max(2_000, this.pollMs);
    if (remaining > interval) this.#approvalTimer = setTimeout(() => void this.#pollApproval(), interval);
  }
  async #pollApproval(): Promise<void> {
    this.#approvalTimer = null; const pending = this.#approval;
    if (!pending?.request || pending.busy || this.#paused) return;
    const {context, navigation, request} = pending;
    if (Date.parse(request.expiresAt) <= Date.now()) { this.#scheduleApprovalPoll(); return; }
    pending.busy = true;
    let completing = false;
    let issuedCredential: {key: string; credential: string} | null = null;
    try {
      this.#assertView(context, navigation, 'pairing-pending');
      const body = {requestId: request.requestId, requestProof: request.requestProof};
      const status = parsePairingRequest(await this.#raw(context, 'POST', '/v1/pairing-requests/status', body, false), false);
      if (this.#approval !== pending) return;
      if (status.requestId !== request.requestId || status.comparisonCode !== request.comparisonCode || status.displayName !== request.displayName
        || status.deviceLabel !== request.deviceLabel || status.expiresAt !== request.expiresAt) throw new ClientError('invalid-pairing-request-response');
      this.#publish({pairingRequest: publicPairingRequest(status), connectivity: 'connected', error: null});
      if (status.status === 'pending') return;
      if (status.status !== 'approved') {
        this.#finishApproval(); this.#publish({stage: 'pairing-required', pairingRequest: null, notice: status.status === 'denied' ? 'The host declined this request. Check with the host before trying again.' : status.status === 'cancelled' ? 'This approval request was cancelled.' : null, error: status.status === 'completed' ? publicMessage(new ClientError('pairing-request-completed')) : null}); return;
      }
      completing = true;
      const next = parseCredentials(await this.#raw(context, 'POST', '/v1/pairing-requests/complete', body, false));
      if (next.displayName !== request.displayName) throw new ClientError('invalid-pairing-request-response');
      this.#assertView(context, navigation, 'pairing-pending'); if (this.#approval !== pending) return;
      const vaultKey = context.vaultKey; if (!vaultKey) throw new ClientError('invalid-pairing-request-response');
      // Approval proof is never persisted; only normal post-approval credentials are.
      issuedCredential = {key: vaultKey, credential: next.deviceCredential}; pending.issuedCredential = issuedCredential;
      await this.vault.save(vaultKey, next); this.#assertView(context, navigation, 'pairing-pending'); if (this.#approval !== pending) throw new ClientError('stale-operation');
      context.credentials = next; issuedCredential = null; pending.issuedCredential = null; this.#authenticationRequired = false; this.#finishApproval();
      this.#publish({stage: 'home', pairingRequest: null, identity: {playerId: next.playerId, displayName: next.displayName}, error: null, notice: 'The host approved this device.'});
      try { await this.#refreshMatches(context, navigation, 'home'); }
      catch (refreshError) { this.#reportFailure(context, navigation, refreshError); }
    } catch (error) {
      if (issuedCredential) {
        this.#blockAbandonedCredential(issuedCredential.key, issuedCredential.credential);
        try { await this.vault.removeIfMatches!(issuedCredential.key, issuedCredential.credential); this.#abandonedCredentials.delete(`${issuedCredential.key}\0${issuedCredential.credential}`); pending.issuedCredential = null; }
        catch { this.#warnUnconfirmedCleanup(context); }
      }
      if (this.#approval !== pending || this.#context !== context || this.#navigation !== navigation || this.#paused) return;
      const terminal = completing || error instanceof ClientError && (error.status >= 400 && error.status < 500 && error.status !== 429 || error.code === 'invalid-pairing-request-response');
      if (terminal) {
        this.#discardApproval(); this.#publish({stage: 'pairing-required', pairingRequest: null, error: completing ? 'The approval result could not be confirmed. Do not keep retrying. Ask the host to review this device before making a new request.' : publicMessage(error)});
      } else this.#publish({connectivity: 'reconnecting', error: publicMessage(error)});
    } finally { if (this.#approval === pending) { pending.busy = false; this.#scheduleApprovalPoll(); } }
  }
  async pair(pairingCode: string, deviceLabel = 'Android device'): Promise<void> {
    const context = this.#context; if (!context || this.#snapshot.stage !== 'pairing-required' || this.#approval) return; const navigation = this.#navigation;
    try { await this.#pair(context, pairingCode, deviceLabel); this.#assertView(context, navigation, 'pairing-required'); await this.#refreshMatches(context, navigation, 'pairing-required'); }
    catch (error) { if (this.#context === context && navigation === this.#navigation) this.#publish({ error: publicMessage(error) }); if (!(error instanceof ClientError && error.code === 'stale-operation')) throw error; }
  }
  async #discovery(context: OperationContext, path: DiscoveryPath, cursor: DiscoveryCursor | null = null): Promise<{ items: ResumableMatch[] | ResumableRoom[]; cursor: DiscoveryCursor | null; unavailable?: boolean }> {
    let value: unknown;
    try { value = await this.#raw(context, 'GET', cursorPath(path, cursor)); }
    catch (error) {
      if (path === '/v1/rooms' && error instanceof ClientError && error.status === 404) return { items: [], cursor: null, unavailable: true };
      throw error;
    }
    return parseDiscovery(value, path, cursor);
  }
  async #refreshMatches(context: OperationContext, navigation: number, stage: ClientSnapshot['stage']): Promise<void> {
    const matches = await this.#discovery(context, '/v1/matches'); this.#assertView(context, navigation, stage);
    const rooms = await this.#discovery(context, '/v1/rooms'); this.#assertView(context, navigation, stage); const gameId = this.#snapshot.gameId;
    this.#publish({ stage: 'home', connectivity: 'connected', matches: (matches.items as ResumableMatch[]).filter(match => !gameId || match.gameId === gameId), matchesNextCursor: matches.cursor,
      rooms: (rooms.items as ResumableRoom[]).filter(room => !gameId || room.gameId === gameId), roomsNextCursor: rooms.cursor,
      room: null, roomCode: null, match: null, pending: null, notice: rooms.unavailable ? 'This server needs an update to find unfinished lobbies. You can still rejoin with the room code.' : null, error: null });
  }
  async refreshMatches(): Promise<void> {
    if (this.#paused) { await this.reconnect(); return; }
    const context = this.#context; if (!context) return; const navigation = this.#nextNavigation();
    try { await this.#refreshMatches(context, navigation, this.#snapshot.stage); }
    catch (error) { try { this.#assertView(context, navigation); this.#publish({ connectivity: 'reconnecting', error: publicMessage(error) }); } catch { return; } throw error; }
    finally { if (this.#context === context && this.#navigation === navigation) this.#schedulePoll(); }
  }
  async #loadMore(kind: 'matches' | 'rooms'): Promise<void> {
    const context = this.#context, cursor = kind === 'matches' ? this.#snapshot.matchesNextCursor : this.#snapshot.roomsNextCursor;
    if (!context || !cursor || this.#snapshot.stage !== 'home' || this.#paused) return;
    const navigation = this.#nextNavigation();
    try {
      const page = await this.#discovery(context, kind === 'matches' ? '/v1/matches' : '/v1/rooms', cursor);
      this.#assertView(context, navigation, 'home'); const gameId = this.#snapshot.gameId;
      if (kind === 'matches') {
        const values = [...this.#snapshot.matches, ...(page.items as ResumableMatch[]).filter(item => !gameId || item.gameId === gameId)];
        this.#publish({ matches: [...new Map(values.map(item => [item.matchId, item])).values()], matchesNextCursor: page.cursor, connectivity: 'connected', error: null });
      } else {
        const values = [...this.#snapshot.rooms, ...(page.items as ResumableRoom[]).filter(item => !gameId || item.gameId === gameId)];
        this.#publish({ rooms: [...new Map(values.map(item => [item.roomId, item])).values()], roomsNextCursor: page.cursor, connectivity: 'connected', error: null });
      }
    } catch (error) {
      try { this.#assertView(context, navigation, 'home'); this.#publish({ connectivity: 'reconnecting', error: publicMessage(error) }); } catch { return; }
      throw error;
    } finally { if (this.#context === context && this.#navigation === navigation) this.#schedulePoll(); }
  }
  async loadMoreMatches(): Promise<void> { await this.#loadMore('matches'); }
  async loadMoreRooms(): Promise<void> { await this.#loadMore('rooms'); }
  async openRoom(roomId: string): Promise<void> {
    const context = this.#context, gameId = this.#snapshot.gameId; if (!context || !gameId || this.#paused) return;
    if (!UUID.test(roomId)) throw new ClientError('invalid-room-response');
    const navigation = this.#nextNavigation(), stage = this.#snapshot.stage;
    try {
      const room = parseRoom(await this.#raw(context, 'GET', `/v1/rooms/${roomId}`), gameId);
      this.#assertView(context, navigation, stage);
      if (room.id !== roomId || !room.members.some(member => member.playerId === context.credentials?.playerId)) throw new ClientError('invalid-room-response');
      const savedRoom = this.#snapshot.rooms.find(item => item.roomId === roomId), member = room.members.find(item => item.playerId === context.credentials?.playerId)!;
      if (savedRoom && (savedRoom.role === 'viewer') !== (member.role === 'viewer')) throw new ClientError('invalid-room-response');
      if (room.status === 'closed') {
        await this.#refreshMatches(context, navigation, stage);
        this.#publish({ notice: 'This room has closed. Ask the host for a new room code.' });
        return;
      }
      this.#publish({ stage: 'lobby', room, roomCode: null, match: null, pending: null, connectivity: 'connected', error: null, notice: room.members.some(member => member.playerId === context.credentials?.playerId && member.role === 'viewer') ? 'Watching restored. You can inspect the game without changing it.' : 'Your room membership was restored. Check your seat and readiness before starting.' });
      if (room.matchId) await this.#openMatch(context, navigation, room.matchId, 'lobby');
    } catch (error) { if (await this.#viewerAccessEnded(context, navigation, error, roomId)) return; if (this.#reportFailure(context, navigation, error)) throw error; }
    finally { if (this.#context === context && this.#navigation === navigation) this.#schedulePoll(); }
  }
  async createRoom(settings:Json={}): Promise<void> {
    const context = this.#context, gameId = this.#snapshot.gameId; if (!context || !gameId || this.#paused || this.#snapshot.stage !== 'home') return; const navigation = this.#nextNavigation();
    settings = checkedRoomSettings(gameId, settings);
    if (!supportsRoomSettings(gameId, settings, this.#snapshot.server)) {
      const error = new ClientError('game-update-required');
      this.#publish({ error: publicMessage(error) });
      throw error;
    }
    let value: unknown;
    try {
      value = await this.#raw(context, 'POST', '/v1/rooms', { gameId, settings }, true, () => this.#assertView(context, navigation, 'home'));
    } catch (error) {
      if (error instanceof ClientError && error.code === 'room-code-unavailable') {
        this.#assertView(context, navigation, 'home');
        this.#publish({ error: publicMessage(error) });
      }
      throw error;
    }
    this.#assertView(context, navigation, 'home');
    const { room, roomCode } = parseCreatedRoom(value, gameId, context.credentials?.playerId);
    this.#publish({ stage: 'lobby', room, roomCode, error: null, notice: 'Room created. Share the room code with the other player.' }); this.#schedulePoll();
  }
  async watchRoom(roomCode: string): Promise<void> { await this.joinRoom(roomCode, 'viewer'); }
  async joinRoom(roomCode: string, mode: 'player' | 'viewer' = 'player'): Promise<void> {
    const context = this.#context, gameId = this.#snapshot.gameId;
    if (!context || !gameId || this.#paused || this.#snapshot.stage !== 'home') return;
    if (mode !== 'player' && mode !== 'viewer') throw new ClientError('invalid-room-response');
    const navigation = this.#nextNavigation();
    try {
      roomCode = checkedRoomCode(roomCode);
      const room = parseRoom(await this.#raw(context, 'POST', '/v1/rooms/join', { roomCode, ...(mode === 'viewer' ? { mode } : {}) }, true, () => this.#assertView(context, navigation, 'home')), gameId);
      this.#assertView(context, navigation, 'home');
      const member = room.members.find(item => item.playerId === context.credentials?.playerId);
      if (!member || (member.role === 'viewer') !== (mode === 'viewer') || room.status === 'closed') throw new ClientError('invalid-room-response');
      this.#pendingLeaveByRoom.delete(room.id);
      this.#publish({ stage: 'lobby', room, roomCode: null, match: null, pending: null, connectivity: 'connected', error: null,
        notice: mode === 'viewer' ? 'Watching this room. You can inspect the game without changing it.' : 'Joined the room. Choose a seat when you are ready.' });
      if (room.matchId) await this.#openMatch(context, navigation, room.matchId, 'lobby');
    } catch (error) { if (await this.#viewerAccessEnded(context, navigation, error)) return; if (this.#reportFailure(context, navigation, error)) throw error; }
    finally { if (this.#context === context && this.#navigation === navigation) this.#schedulePoll(); }
  }
  #canChangeRoom(): boolean {
    return !this.#paused && this.#snapshot.stage === 'lobby' && this.#snapshot.room?.status === 'lobby'
      && this.#snapshot.room?.members.some(member => member.playerId === this.#snapshot.identity?.playerId && member.role !== 'viewer') === true;
  }
  #assertActor(context: OperationContext, navigation: number, matchId: string): void {
    this.#assertView(context, navigation, 'match', matchId);
    if (this.#snapshot.match?.viewer.kind !== 'actor') throw new ClientError('viewer-read-only');
  }
  async #updateRoom(context: OperationContext, navigation: number, roomId: string, method: 'GET' | 'PUT', path: string, body?: unknown): Promise<void> {
    const gameId = this.#snapshot.gameId; if (!gameId) return; const read = ++this.#roomRead; const room = parseRoom(await this.#raw(context, method, path, body, true, method === 'PUT' ? () => { this.#assertView(context, navigation, 'lobby', roomId); if (!this.#canChangeRoom()) throw new ClientError('viewer-read-only'); } : undefined), gameId);
    this.#assertView(context, navigation, 'lobby', roomId);
    const previous = this.#snapshot.room?.members.find(member => member.playerId === context.credentials?.playerId);
    const member = room.members.find(item => item.playerId === context.credentials?.playerId);
    if (room.id !== roomId || !member || previous && (previous.role === 'viewer') !== (member.role === 'viewer')) throw new ClientError('invalid-room-response');
    if (read !== this.#roomRead) throw new ClientError('stale-operation');
    if (room.status === 'closed') {
      await this.#refreshMatches(context, navigation, 'lobby');
      this.#publish({ notice: member.role === 'viewer' ? 'The room you were watching has closed. Ask the host for a new room code to watch another game.' : 'This room has closed. Ask the host for a new room code.' });
      return;
    }
    this.#publish({ room, connectivity: 'connected', error: null });
    if (room.matchId) await this.#openMatch(context, navigation, room.matchId, 'lobby');
  }
  async claimSeat(index: number): Promise<void> {
    const context = this.#context, room = this.#snapshot.room; if (!context || !room || !this.#canChangeRoom()) return; const navigation = this.#nextNavigation();
    try { await this.#updateRoom(context, navigation, room.id, 'PUT', `/v1/rooms/${room.id}/seats/${index}`); }
    finally { if (this.#context === context && this.#navigation === navigation && this.#snapshot.stage === 'lobby') this.#schedulePoll(); }
  }
  async setReady(ready: boolean): Promise<void> {
    const context = this.#context, room = this.#snapshot.room; if (!context || !room || !this.#canChangeRoom()) return; const navigation = this.#nextNavigation();
    try { await this.#updateRoom(context, navigation, room.id, 'PUT', `/v1/rooms/${room.id}/readiness`, { ready }); }
    finally { if (this.#context === context && this.#navigation === navigation && this.#snapshot.stage === 'lobby') this.#schedulePoll(); }
  }
  async setComputerSeat(index:number,level:1|2|3|4|5|null):Promise<void>{
    const context=this.#context,room=this.#snapshot.room;if(!context||!room||!this.#canChangeRoom())return;const navigation=this.#nextNavigation();
    try{await this.#updateRoom(context,navigation,room.id,'PUT',`/v1/rooms/${room.id}/computers/${index}`,{level});}
    finally{if(this.#context===context&&this.#navigation===navigation&&this.#snapshot.stage==='lobby')this.#schedulePoll();}
  }
  async startMatch(): Promise<void> {
    const context = this.#context, room = this.#snapshot.room; if (!context || !room || !this.#canChangeRoom()) return; const navigation = this.#nextNavigation();
    try {
      const value = await this.#raw(context, 'POST', `/v1/rooms/${room.id}/start`, undefined, true, () => { this.#assertView(context, navigation, 'lobby', room.id); if (!this.#canChangeRoom()) throw new ClientError('viewer-read-only'); }); this.#assertView(context, navigation, 'lobby', room.id);
      await this.#openMatch(context, navigation, parseStartedMatchId(value), 'lobby');
    } finally { if (this.#context === context && this.#navigation === navigation && this.#snapshot.stage === 'lobby') this.#schedulePoll(); }
  }
  async leaveRoom(): Promise<void> {
    const context = this.#context, stage = this.#snapshot.stage;
    const roomId = stage === 'lobby' ? this.#snapshot.room?.id : stage === 'match' ? this.#snapshot.match?.roomId : null;
    if (!context || !roomId || (stage !== 'lobby' && stage !== 'match') || this.#snapshot.pending) return;
    const navigation = this.#nextNavigation();
    const commandId = this.#pendingLeaveByRoom.get(roomId) ?? this.commandId();
    this.#pendingLeaveByRoom.set(roomId, commandId);
    try {
      const value = await this.#raw(context, 'POST', `/v1/rooms/${roomId}/leave`, {
        protocolVersion: APP_PROTOCOL_VERSION, type: 'room.leave', roomId, commandId,
      });
      this.#assertView(context, navigation, stage, stage === 'match' ? this.#snapshot.match?.matchId : roomId);
      validateLeaveRoom(value, roomId);
      if (this.#pendingLeaveByRoom.get(roomId) === commandId) this.#pendingLeaveByRoom.delete(roomId);
      await this.#refreshMatches(context, navigation, stage);
    } catch (error) { if (await this.#viewerAccessEnded(context, navigation, error, roomId)) return; if (this.#reportFailure(context, navigation, error)) throw error; }
    finally { if (this.#context === context && this.#navigation === navigation) this.#schedulePoll(); }
  }
  async #openMatch(context: OperationContext, navigation: number, matchId: string, fromStage: ClientSnapshot['stage']): Promise<void> {
    const gameId = this.#snapshot.gameId; if (!gameId) return;
    const match = parseMatch(await this.#raw(context, 'GET', `/v1/matches/${matchId}?sinceRevision=0`), matchId, gameId);
    this.#assertView(context, navigation, fromStage, fromStage === 'lobby' ? this.#snapshot.room?.id : undefined);
    if (fromStage === 'lobby' && this.#snapshot.room?.id !== match.roomId) throw new ClientError('invalid-match-response');
    const room = this.#snapshot.room?.id === match.roomId ? this.#snapshot.room : null;
    const member = room?.members.find(item => item.playerId === context.credentials?.playerId);
    const savedRoom = this.#snapshot.rooms.find(item => item.roomId === match.roomId);
    if (savedRoom?.role === 'viewer' && match.viewer.kind !== 'spectator') throw new ClientError('invalid-match-response');
    if (room && room.matchId && room.matchId !== matchId || member?.role === 'viewer' && match.viewer.kind !== 'spectator'
      || member && match.viewer.kind === 'actor' && member.actorId !== match.viewer.actorId) throw new ClientError('invalid-match-response');
    let journalCleanupFailed = false;
    if (match.viewer.kind === 'spectator') {
      const inaccessible = this.#pendingByMatch.get(matchId);
      if (inaccessible) journalCleanupFailed = !(await this.#removePending(context, inaccessible));
      this.#assertView(context, navigation, fromStage, fromStage === 'lobby' ? this.#snapshot.room?.id : undefined);
    }
    const pending = match.viewer.kind === 'actor' ? this.#pendingByMatch.get(matchId) ?? null : null;
    const roomCode = member?.role === 'host' ? this.#snapshot.roomCode : null;
    this.#publish({ stage: 'match', match, room, roomCode, connectivity: 'connected', pending,
      notice: pending ? 'An earlier request still needs confirmation. Retry it safely.' : null,
      error: journalCleanupFailed ? publicMessage(new ClientError('pending-command-cleanup-unavailable')) : null }); this.#schedulePoll();
  }
  async openMatch(matchId: string): Promise<void> {
    const context = this.#context; if (!context) return; const navigation = this.#nextNavigation();
    try { await this.#openMatch(context, navigation, matchId, this.#snapshot.stage); }
    catch (error) { if (this.#reportFailure(context, navigation, error)) throw error; }
    finally { if (this.#context === context && this.#navigation === navigation) this.#schedulePoll(); }
  }
  async watchRematch(): Promise<void> {
    const context = this.#context, source = this.#snapshot.match, gameId = this.#snapshot.gameId;
    if (!context || !source || !gameId || this.#paused || this.#snapshot.stage !== 'match'
      || source.viewer.kind !== 'spectator' || source.lifecycle !== 'completed' || !source.controls.rematchMatchId || this.#snapshot.pending
      || this.#snapshot.room?.id !== source.roomId || !this.#snapshot.room.members.some(member => member.playerId === context.credentials?.playerId && member.role === 'viewer')) return;
    const targetMatchId = source.controls.rematchMatchId, navigation = this.#nextNavigation();
    const authorize = () => {
      this.#assertView(context, navigation, 'match', source.matchId);
      const current = this.#snapshot.match;
      if (current?.viewer.kind !== 'spectator' || current.lifecycle !== 'completed' || current.controls.rematchMatchId !== targetMatchId
        || !this.#snapshot.room?.members.some(member => member.playerId === context.credentials?.playerId && member.role === 'viewer')) throw new ClientError('stale-operation');
    };
    try {
      const room = parseRoom(await this.#raw(context, 'POST', `/v1/matches/${source.matchId}/watch-rematch`, undefined, true, authorize), gameId);
      authorize();
      const member = room.members.find(item => item.playerId === context.credentials?.playerId);
      if (room.status !== 'started' || room.id === source.roomId || room.matchId !== targetMatchId || member?.role !== 'viewer') throw new ClientError('invalid-room-response');
      this.#pendingLeaveByRoom.delete(room.id);
      this.#publish({ stage: 'lobby', room, roomCode: null, match: null, pending: null, connectivity: 'connected', error: null, notice: 'Watching the rematch. You can inspect the game without changing it.' });
      await this.#openMatch(context, navigation, targetMatchId, 'lobby');
    } catch (error) { if (await this.#viewerAccessEnded(context, navigation, error)) return; if (this.#reportFailure(context, navigation, error)) throw error; }
    finally { if (this.#context === context && this.#navigation === navigation) this.#schedulePoll(); }
  }
  async #reconcile(context: OperationContext, navigation: number, matchId: string, resolution?: { commandId: string; minimumRevision: number; notice?: string | null }): Promise<void> {
    const current = this.#snapshot.match, gameId = this.#snapshot.gameId; if (!current || current.matchId !== matchId || !gameId) return;
    const match = parseMatch(await this.#raw(context, 'GET', `/v1/matches/${matchId}?sinceRevision=${current.revision}`), matchId, gameId);
    this.#assertView(context, navigation, 'match', matchId);
    if (match.roomId !== current.roomId || match.viewer.kind !== current.viewer.kind
      || match.viewer.kind === 'actor' && current.viewer.kind === 'actor' && match.viewer.actorId !== current.viewer.actorId) throw new ClientError('invalid-match-response');
    const latestRevision = this.#snapshot.match?.revision ?? 0;
    let pending = this.#snapshot.pending;
    let cleanupFailed = false;
    const resolvePending = async (): Promise<void> => {
      if (!pending) return;
      const resolved = pending;
      if (await this.#removePending(context, resolved)) { pending = null; cleanupFailed = false; }
      else { pending = { ...resolved, state: 'uncertain' }; cleanupFailed = true; }
      this.#assertView(context, navigation, 'match', matchId);
    };
    if (resolution && pending?.commandId === resolution.commandId && latestRevision >= resolution.minimumRevision) await resolvePending();
    if (match.revision < latestRevision) {
      if (pending !== this.#snapshot.pending) this.#publish({ pending, connectivity: 'connected',
        error: cleanupFailed ? publicMessage(new ClientError('pending-command-cleanup-unavailable')) : null,
        notice: cleanupFailed ? 'The confirmed request remains locked until private recovery cleanup succeeds.'
          : resolution?.notice !== undefined ? resolution.notice : 'Confirmation received. The server-confirmed match is current.' });
      return;
    }
    const gap = match.revision > current.revision + 1 || !match.reconciliation.completeEventWindow;
    if (resolution && pending?.commandId === resolution.commandId && match.revision >= resolution.minimumRevision) await resolvePending();
    this.#publish({ match, pending, connectivity: 'connected',
      error: cleanupFailed ? publicMessage(new ClientError('pending-command-cleanup-unavailable')) : null,
      notice: cleanupFailed ? 'The confirmed request remains locked until private recovery cleanup succeeds.'
        : resolution?.notice !== undefined ? resolution.notice : (gap ? 'The latest authoritative position was restored after missed updates.' : pending ? this.#snapshot.notice : resolution ? 'The authoritative position is up to date.' : null) });
  }
  async reconcile(): Promise<void> {
    if (this.#paused) { await this.reconnect(); return; }
    this.#stopPolling();
    const context = this.#context, match = this.#snapshot.match; if (!context || !match) return; const navigation = this.#navigation;
    try { await this.#reconcile(context, navigation, match.matchId); }
    catch (error) { if (await this.#viewerAccessEnded(context, navigation, error)) return; try { this.#assertView(context, navigation, 'match', match.matchId); this.#publish({ connectivity: 'reconnecting', error: publicMessage(error) }); } catch { return; } throw error; }
    finally { if (this.#context === context && this.#navigation === navigation) this.#schedulePoll(); }
  }
  async sendAction(action: PendingCommand['action']): Promise<void> {
    const context = this.#context, match = this.#snapshot.match; if (!context || !match || this.#paused || match.viewer.kind !== 'actor' || this.#snapshot.pending || match.lifecycle !== 'active') return;
    const pending: PendingCommand = { commandId: this.commandId(), commandType: 'game.action', matchId: match.matchId, expectedRevision: match.revision, action: { ...action }, state: 'sending' };
    await this.#sendPending(context, pending, 'Waiting for the server to confirm this move.');
  }
  async sendLifecycle(action: LifecycleAction): Promise<void> {
    const context = this.#context, match = this.#snapshot.match;
    if (!context || !match || this.#paused || match.viewer.kind !== 'actor' || this.#snapshot.pending || !match.controls.available.includes(action.type)) return;
    const pending: PendingCommand = { commandId: this.commandId(), commandType: 'match.lifecycle', matchId: match.matchId, expectedRevision: match.revision, action: { ...action }, state: 'sending' };
    await this.#sendPending(context, pending, 'Waiting for the server to confirm this match decision.');
  }
  async advanceComputers():Promise<void>{
    const context=this.#context,match=this.#snapshot.match;if(!context||!match||this.#paused||match.viewer.kind!=='actor'||this.#snapshot.pending||match.lifecycle!=='active')return;
    const pending:PendingCommand={commandId:this.commandId(),commandType:'match.computers.advance',matchId:match.matchId,expectedRevision:match.revision,action:{type:'advance'},state:'sending'};
    await this.#sendPending(context,pending,'Waiting for the server to finish bounded computer work.');
  }
  async #sendPending(context: OperationContext, pending: PendingCommand, notice: string): Promise<void> {
    const navigation = this.#navigation, gameId = this.#snapshot.gameId;
    this.#assertActor(context, navigation, pending.matchId);
    if (this.pendingStore) {
      if (!gameId) return;
      try { await this.pendingStore.save(this.#pendingScope(context), pendingJournalEntry(this.#pendingScope(context), gameId, pending)); }
      catch {
        try {
          this.#assertActor(context, navigation, pending.matchId);
          this.#publish({ error: publicMessage(new ClientError('pending-command-storage-unavailable')),
            notice: 'The request was not sent because private recovery could not be saved.' });
        } catch { /* The old screen no longer owns this intent. */ }
        return;
      }
      try { this.#assertActor(context, navigation, pending.matchId); } catch { return; }
    }
    const owner = Symbol(pending.commandId); this.#deliveryOwners.set(pending.matchId, owner);
    this.#pendingByMatch.set(pending.matchId, pending); this.#publish({ pending, error: null, notice }); await this.#deliver(context, navigation, pending, owner);
  }
  async retryPending(): Promise<void> {
    const context = this.#context, pending = this.#snapshot.pending;
    if (!context || !pending || this.#paused || this.#snapshot.match?.viewer.kind !== 'actor' || pending.state !== 'uncertain' || pending.matchId !== this.#snapshot.match?.matchId || this.#deliveryOwners.has(pending.matchId)) return;
    const owner = Symbol(pending.commandId), sending = { ...pending, state: 'sending' as const };
    this.#deliveryOwners.set(pending.matchId, owner); this.#pendingByMatch.set(pending.matchId, sending); this.#publish({ pending: sending, error: null });
    await this.#deliver(context, this.#navigation, sending, owner);
  }
  async #deliver(context: OperationContext, navigation: number, pending: PendingCommand, owner: symbol): Promise<void> {
    try {
      const request = commandRequest(pending);
      const body = await this.#raw(context, 'POST', request.path, request.body, true, () => this.#assertActor(context, navigation, pending.matchId));
      this.#assertView(context, navigation, 'match', pending.matchId);
      if (this.#deliveryOwners.get(pending.matchId) !== owner || this.#snapshot.pending?.commandId !== pending.commandId) return;
      const { minimumRevision, notice, rejectionNotice } = parseCommandReceipt(body, pending);
      const reconciling = { ...pending, state: 'reconciling' as const };
      this.#pendingByMatch.set(pending.matchId, reconciling);
      this.#publish({ pending: reconciling, notice });
      await this.#reconcile(context, navigation, pending.matchId, { commandId: pending.commandId, minimumRevision, notice: rejectionNotice });
    } catch (error) {
      try { this.#assertView(context, navigation, 'match', pending.matchId); } catch { return; }
      const current = this.#snapshot.pending; if (this.#deliveryOwners.get(pending.matchId) !== owner || current?.commandId !== pending.commandId) return;
      const uncertain = { ...pending, state: 'uncertain' as const }; this.#pendingByMatch.set(pending.matchId, uncertain);
      this.#publish({ pending: uncertain, connectivity: 'reconnecting', error: this.#authenticationRequired ? `${publicMessage(error)} The pending request has not been confirmed.` : 'The result is uncertain. Reconnect or retry the same request safely.' });
    } finally { if (this.#deliveryOwners.get(pending.matchId) === owner) this.#deliveryOwners.delete(pending.matchId); }
  }
  pause(): void {
    if (this.#paused) return; const wasApproval = !!this.#approval || this.#snapshot.stage === 'pairing-pending'; const abandonedApproval = this.#approval; if (abandonedApproval?.issuedCredential) this.#blockAbandonedCredential(abandonedApproval.issuedCredential.key, abandonedApproval.issuedCredential.credential); this.#finishApproval(); this.#paused = true; this.#pollOwner = null; this.#roomRead += 1; this.#recovery = null; this.#generation += 1; if (this.#context) this.#context = { ...this.#context, generation: this.#generation };
    this.#context?.transport.cancelAll(); if (abandonedApproval?.request) this.#cancelApprovalOnServer(abandonedApproval.context, abandonedApproval.request); this.#deliveryOwners.clear(); this.#stopPolling(); const pending = this.#snapshot.pending ? { ...this.#snapshot.pending, state: 'uncertain' as const } : null;
    if (pending) this.#pendingByMatch.set(pending.matchId, pending); this.#publish({ stage: wasApproval ? 'pairing-required' : this.#snapshot.stage === 'connecting' ? 'setup' : this.#snapshot.stage, pairingRequest: null, connectivity: 'paused', pending, notice: wasApproval ? 'Approval stopped when the app paused and cleanup is being attempted. If already approved, ask the host operator to review this device before requesting again.' : 'Local network play is paused. The match stays on the server.' });
  }
  async resume(): Promise<void> {
    if (!this.#paused && this.#snapshot.connectivity !== 'reconnecting') return;
    await this.reconnect();
  }
  async reconnect(): Promise<void> {
    const context = this.#context, navigation = this.#navigation; if (!context) return;
    if (this.#recovery?.context === context && this.#recovery.navigation === navigation) return this.#recovery.promise;
    this.#paused = false; this.#stopPolling();
    if (this.#snapshot.stage === 'setup') { this.#publish({ connectivity: 'offline', notice: 'Connection was interrupted. Check the server details and choose Connect securely when ready.' }); return; }
    this.#publish({ connectivity: 'reconnecting', error: null });
    const promise = (async () => {
      try {
        if (this.#snapshot.stage === 'match' && this.#snapshot.match) {
          const matchId = this.#snapshot.match.matchId; await this.#reconcile(context, navigation, matchId);
          this.#assertView(context, navigation, 'match', matchId); if (this.#snapshot.pending?.state === 'uncertain') await this.retryPending();
        } else if (this.#snapshot.stage === 'lobby' && this.#snapshot.room) {
          await this.#updateRoom(context, navigation, this.#snapshot.room.id, 'GET', `/v1/rooms/${this.#snapshot.room.id}`);
        } else if (context.credentials) await this.#refreshMatches(context, navigation, this.#snapshot.stage);
        else this.#publish({ connectivity: 'connected' });
      } catch (error) {
        if (await this.#viewerAccessEnded(context, navigation, error)) return;
        if (error instanceof ClientError && error.code === 'stale-operation') return;
        try { this.#assertView(context, navigation); this.#publish({ connectivity: 'reconnecting', error: publicMessage(error) }); } catch { /* stale reconnect */ }
      } finally {
        if (this.#context === context && this.#navigation === navigation) this.#schedulePoll();
      }
    })();
    const recovery = { context, navigation, promise }; this.#recovery = recovery;
    try { await promise; } finally { if (this.#recovery === recovery) this.#recovery = null; }
  }
  async selectGame(gameId: SupportedGameId): Promise<void> {
    if (this.#snapshot.gameId === gameId) return;
    const context = this.#context, identity = this.#snapshot.server;
    if (identity) requireSupported(identity, gameId);
    this.#nextNavigation(); context?.transport.cancelAll(); this.#deliveryOwners.clear();
    for (const [matchId, pending] of this.#pendingByMatch) if (pending.state !== 'uncertain') this.#pendingByMatch.set(matchId, { ...pending, state: 'uncertain' });
    const navigation = this.#navigation;
    this.#publish({ gameId, stage: context?.credentials ? 'home' : identity ? 'pairing-required' : 'setup', room: null, roomCode: null, match: null, pairingRequest: null, pending: null, matches: [], matchesNextCursor: null, rooms: [], roomsNextCursor: null, notice: null, error: null });
    if (context?.credentials) {
      try {
        await this.#refreshMatches(context, navigation, 'home');
        try { await this.#restorePending(context, gameId); }
        catch (journalError) { this.#assertView(context, navigation, 'home'); this.#publish({ error: publicMessage(journalError) }); }
      }
      catch (error) { if (this.#reportFailure(context, navigation, error)) throw error; }
      finally { if (this.#context === context && this.#navigation === navigation) this.#schedulePoll(); }
    }
  }
  leaveScreen(): void {
    this.#nextNavigation(); this.#deliveryOwners.clear(); this.#context?.transport.cancelAll();
    for (const [matchId, pending] of this.#pendingByMatch) if (pending.state !== 'uncertain') this.#pendingByMatch.set(matchId, { ...pending, state: 'uncertain' });
    this.#publish({ stage: this.#context?.credentials ? 'home' : 'setup', room: null, roomCode: null, match: null, pairingRequest: null, pending: null, notice: 'You left the screen without resigning. The server keeps the match available.', error: null });
  }
  changeServer(): void {
    this.#nextNavigation(); this.#generation += 1; const old = this.#context; this.#context = null; old?.transport.cancelAll();
    this.#pendingByMatch.clear(); this.#pendingLeaveByRoom.clear(); this.#deliveryOwners.clear(); this.#authenticationRequired = false; this.#paused = false; this.#snapshot = INITIAL; this.#listeners.forEach(listener => listener());
  }
  #schedulePoll(): void {
    this.#stopPolling();
    const stage = this.#snapshot.stage;
    if (!this.#paused && !this.#authenticationRequired && this.#context && (stage === 'match' || stage === 'lobby' && this.#snapshot.room?.status !== 'closed' || (stage === 'home' && this.#snapshot.connectivity === 'reconnecting'))) {
      this.#pollTimer = setTimeout(() => void this.#runPoll(), this.pollMs);
    }
  }
  async #runPoll(): Promise<void> {
    this.#pollTimer = null; if (this.#paused) return;
    if (this.#pollOwner || this.#recovery) { this.#schedulePoll(); return; }
    const context = this.#context; if (!context) return; const navigation = this.#navigation, stage = this.#snapshot.stage;
    const id = stage === 'match' ? this.#snapshot.match?.matchId : stage === 'lobby' ? this.#snapshot.room?.id : null;
    if (!id && stage !== 'home') return;
    const owner = Symbol('poll'); this.#pollOwner = owner;
    try {
      if (stage === 'match' && id) await this.#reconcile(context, navigation, id);
      else if (stage === 'lobby' && id) await this.#updateRoom(context, navigation, id, 'GET', `/v1/rooms/${id}`);
      else await this.#refreshMatches(context, navigation, stage);
    } catch (error) { if (await this.#viewerAccessEnded(context, navigation, error)) return; if (error instanceof ClientError && error.code === 'stale-operation') return; try { this.#assertView(context, navigation, stage, id ?? undefined); this.#publish({ connectivity: 'reconnecting', error: publicMessage(error) }); } catch { /* stale poll */ } }
    finally {
      if (this.#pollOwner === owner) {
        this.#pollOwner = null;
        if (this.#context === context && this.#navigation === navigation && !this.#paused) this.#schedulePoll();
      }
    }
  }
  #stopPolling(): void { if (this.#pollTimer) clearTimeout(this.#pollTimer); this.#pollTimer = null; }
}

export function createMemoryVault(): CredentialVault {
  const values = new Map<string, StoredCredentials>();
  return {
    async load(key) {
      return values.get(key) ?? null;
    },
    async save(key, value) {
      values.set(key, {
        ...value
      });
    },
    async remove(key) {
      values.delete(key);
    },
    async removeIfMatches(key, deviceCredential) {
      if (values.get(key)?.deviceCredential === deviceCredential) values.delete(key);
    }
  };
}
