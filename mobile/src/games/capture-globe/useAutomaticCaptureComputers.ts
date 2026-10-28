import { useEffect, useRef, useState } from 'react';
import { CAPTURE_AI_VISIBLE_STEP_MS } from './activity';
import type { LanMultiplayerClient, MatchView, PendingCommand } from '@little-game-hub/multiplayer-client';

/** Drive live LAN computer turns, never lobby readiness or an uncertain command.
 * The server locks/revision-checks each bounded receipt; another connected human
 * may safely win the race. A changed revision continues the next bounded batch.
 */
export function useAutomaticCaptureComputers({ match, pending, connectivity, client }: {
  match: MatchView;
  pending: PendingCommand | null;
  connectivity: string;
  client: Pick<LanMultiplayerClient, 'advanceComputers'>;
}) {
  const actor = match.viewer.kind === 'actor' ? match.viewer.actorId : null;
  const key = `${match.matchId}:${actor}:${match.revision}`;
  const eligible = match.gameId === 'capture-globe.conquest.v1' && match.lifecycle === 'active'
    && actor !== null && !!match.computerTurn && connectivity === 'connected' && pending === null;
  const attempted = useRef<{ key: string; client: typeof client } | null>(null);
  const mounted = useRef(false);
  const [finished, setFinished] = useState<typeof attempted.current>(null);
  const [retryCount, setRetryCount] = useState(0);
  const latest = useRef({ key, eligible }); latest.current = { key, eligible };
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => {
    if (!eligible || attempted.current?.key === key && attempted.current.client === client) return;
    // Defer past the current render and cancel if a pause, pending command,
    // navigation, or newer server snapshot arrives before this work starts.
    // A short visual beat between small authoritative Capture receipts exposes
    // real intermediate boards, without a human Ready/Continue barrier.
    const timer = setTimeout(() => {
      const attempt = { key, client }; attempted.current = attempt;
      const advance = async () => { await client.advanceComputers(); };
      void advance().catch(() => {
        // The client normally exposes uncertain delivery in its snapshot.
        // Unexpected failures get one explicit retry, not an automatic loop.
      }).finally(() => { if (mounted.current && attempted.current === attempt) setFinished(attempt); });
    }, CAPTURE_AI_VISIBLE_STEP_MS);
    return () => clearTimeout(timer);
  }, [client, key, eligible, retryCount]);
  const paused = eligible && finished?.key === key && finished.client === client;
  const retry = () => {
    if (!paused || !latest.current.eligible || latest.current.key !== key) return;
    attempted.current = null; setFinished(null); setRetryCount(value => value + 1);
  };
  return { paused, retry };
}
