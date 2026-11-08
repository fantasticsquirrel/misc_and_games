export interface BattleshipLayoutSize { readonly width: number; readonly height: number }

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
