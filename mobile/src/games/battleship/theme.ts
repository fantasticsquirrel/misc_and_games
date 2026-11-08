export const battleshipColors = {
  grid: '#43585e',
  water: '#eaf4f7',
  ship: '#d9d4c7',
  miss: '#f8fbfc',
  hit: '#f4c7a8',
  sunk: '#9dabae',
  selected: '#fff0c7',
  selectedBorder: '#8b3f19',
  symbol: '#243b44',
} as const;

export const battleshipSymbols = {
  unknown: '',
  water: '',
  ship: '▰',
  miss: '○',
  hit: '×',
  sunk: '■',
  selected: '◎',
} as const;
