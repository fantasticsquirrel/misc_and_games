export interface BattleshipLayoutSize { readonly width: number; readonly height: number }

export const PLACEMENT_TARGET = 48;

/** A bounded grid of whole, full-size targets, not a scaled or scrollable board. */
export function magnifiedPlacement(
  boardSize: number,
  { width, height }: BattleshipLayoutSize,
  origin: { readonly row: number; readonly col: number },
) {
  const header = Math.min(20, width, height);
  const count = (space: number) => Math.max(1, Math.min(boardSize, Math.floor((space - header) / PLACEMENT_TARGET)));
  const rows = count(height), cols = count(width);
  return {
    header, rows, cols,
    cellSize: Math.min((width - header) / cols, (height - header) / rows),
    row: Math.max(0, Math.min(boardSize - rows, origin.row)),
    col: Math.max(0, Math.min(boardSize - cols, origin.col)),
  };
}

export function battleshipBoardLayout(
  window: BattleshipLayoutSize & { readonly fontScale?: number },
  measured: BattleshipLayoutSize | null,
  maximum: number,
  minimum = 96,
) {
  const width = measured?.width && measured.width > 0 ? measured.width : window.width;
  const height = measured?.height && measured.height > 0 ? measured.height : window.height;
  const fontScale = Math.max(1, window.fontScale ?? 1);
  const wide = width >= 600 && width > height;
  const controlWidth = Math.min(360, Math.max(220, 240 * fontScale));
  const controlHeight = Math.min(Math.max(140, 150 * fontScale), Math.max(0, height - minimum));
  const widthBudget = wide ? width - controlWidth - 10 : width;
  const heightBudget = wide ? height : height - controlHeight;
  return { wide, size: Math.max(minimum, Math.min(maximum, widthBudget, heightBudget)) };
}
