export type AiLevel = 1 | 2 | 3 | 4 | 5;
export type Opponent = 'human' | 'computer';
export interface BoardMatchOptions {
  opponent: Opponent;
  level: AiLevel;
  humanFirst: boolean;
}
export interface SearchResult<Move> {
  move: Move | null;
  nodes: number;
  depth: number;
}
/** A local rules search; yielding transfers control back to the UI scheduler. */
export type SearchTask<Move> = Generator<void, SearchResult<Move>, void>;
