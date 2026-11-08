export interface PendingCommandJournalScope {
  readonly serverId: string;
  readonly certificatePin: string;
  readonly endpointHost: string;
  readonly endpointPort: number;
  readonly playerId: string;
}

/** Stores command envelopes only. Credentials and session tokens are forbidden. */
export interface PendingCommandStore {
  load(scope: PendingCommandJournalScope): Promise<readonly unknown[]>;
  save(scope: PendingCommandJournalScope, entry: unknown): Promise<void>;
  remove(scope: PendingCommandJournalScope, matchId: string, commandId: string): Promise<void>;
}

function scopeKey(scope: PendingCommandJournalScope): string {
  return `${scope.serverId}\0${scope.certificatePin}\0${scope.endpointHost}\0${scope.endpointPort}\0${scope.playerId}`;
}

/** JSON round-tripping gives the store an owned, runtime-portable value without
 * depending on structuredClone support in a particular Hermes release. */
function jsonClone<T>(value: T): T {
  const encoded = JSON.stringify(value);
  if (typeof encoded !== 'string') throw new Error('Pending command is not serializable');
  return JSON.parse(encoded) as T;
}

export function createMemoryPendingCommandStore(): PendingCommandStore {
  const values = new Map<string, unknown[]>();
  return {
    async load(scope) {
      return jsonClone(values.get(scopeKey(scope)) ?? []);
    },
    async save(scope, entry) {
      const key = scopeKey(scope), current = values.get(key) ?? [];
      const candidate = entry as { matchId?: unknown };
      values.set(key, jsonClone([
        ...current.filter(value => (value as { matchId?: unknown }).matchId !== candidate.matchId),
        entry,
      ]));
    },
    async remove(scope, matchId, commandId) {
      const key = scopeKey(scope), current = values.get(key) ?? [];
      values.set(key, current.filter(value => {
        const candidate = value as { matchId?: unknown; commandId?: unknown };
        return candidate.matchId !== matchId || candidate.commandId !== commandId;
      }));
    },
  };
}
