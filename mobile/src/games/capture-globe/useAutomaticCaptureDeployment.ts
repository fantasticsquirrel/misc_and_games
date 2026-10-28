import { useEffect, useRef } from 'react';
import type { LanMultiplayerClient, MatchView, PendingCommand } from '@little-game-hub/multiplayer-client';

/** Skip only an empty card decision, using the server's legal actions. Never place troops. */
export function useAutomaticCaptureDeployment({ match, pending, connectivity, client }: {
  match: MatchView;
  pending: PendingCommand | null;
  connectivity: string;
  client: Pick<LanMultiplayerClient, 'sendAction'>;
}) {
  const actor = match.viewer.kind === 'actor' ? match.viewer.actorId : null;
  const state = match.state as { phase?: string; turnActorId?: string | null };
  const advertised = (type: string) => match.availableActions.some(action =>
    action !== null && typeof action === 'object' && !Array.isArray(action) && action.type === type);
  const key = `${match.matchId}:${actor}:${match.revision}`;
  const eligible = match.gameId === 'capture-globe.conquest.v1' && match.lifecycle === 'active'
    && actor !== null && actor === state.turnActorId && state.phase === 'trade'
    && !match.computerTurn && connectivity === 'connected' && pending === null
    && advertised('begin-deploy') && !advertised('trade');
  const attempted = useRef<string | null>(null);
  // Explicit commands take precedence over work queued by this render.
  const cancel = () => { attempted.current = key; };
  useEffect(() => {
    if (!eligible || attempted.current === key) return;
    const timer = setTimeout(() => {
      if (attempted.current === key) return;
      attempted.current = key;
      const send = async () => { await client.sendAction({ type: 'begin-deploy' }); };
      // Delivery/rejection and uncertain-request retry remain owned by the LAN client.
      // Never loop on an unchanged snapshot, even after reconnecting.
      void send().catch(() => undefined);
    }, 20);
    return () => clearTimeout(timer);
  }, [client, key, eligible]);
  return cancel;
}
