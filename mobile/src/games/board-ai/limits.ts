import type { AiLevel } from './types';

/** Elapsed search budgets, including waits between cooperative slices.
 * These are not hard preemption: history replay, a legal fallback and the current
 * rules-engine operation must finish before a valid result can be returned.
 */
export const AI_TIME_LIMIT_MS: Readonly<Record<AiLevel, number>> = Object.freeze({
  1: 150,
  2: 300,
  3: 600,
  4: 1000,
  5: 1500,
});
