export interface PendingCommandJournalScope {
  readonly serverId: string;
  readonly certificatePin: string;
  readonly playerId: string;
}

/** Stores command envelopes only. Credentials and session tokens are forbidden. */
export interface PendingCommandStore {
  load(scope: PendingCommandJournalScope): Promise<readonly unknown[]>;
  save(scope: PendingCommandJournalScope, entry: unknown): Promise<void>;
  remove(scope: PendingCommandJournalScope, matchId: string, commandId: string): Promise<void>;
}

function scopeKey(scope: PendingCommandJournalScope): string {
  return `${scope.serverId}\0${scope.certificatePin}\0${scope.playerId}`;
}

export function createMemoryPendingCommandStore(): PendingCommandStore {
  const values = new Map<string, unknown[]>();
  return {
    async load(scope) {
      return structuredClone(values.get(scopeKey(scope)) ?? []);
    },
    async save(scope, entry) {
      const key = scopeKey(scope), current = values.get(key) ?? [];
      const candidate = entry as { matchId?: unknown };
      values.set(key, structuredClone([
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
