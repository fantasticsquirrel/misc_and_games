import { createSnake, tick, turn, type Cell, type Direction, type SnakeState } from './engine';

export const SNAKE_MODES = ['classic','power','survival','rival'] as const;
export type SnakeMode = typeof SNAKE_MODES[number];
export const SNAKE_DIFFICULTIES = ['easy','normal','quick'] as const;
export type SnakeDifficulty = typeof SNAKE_DIFFICULTIES[number];
export type SnakePower = 'slow' | 'shield' | 'double' | 'trim';
export interface Session extends SnakeState {
  mode: SnakeMode;
  ticks: number;
  effects: { slow: number; shield: boolean; double: number };
  pickup: (Cell & { type: SnakePower; expiresAt: number }) | null;
  obstacles: (Cell & { activeAt: number; expiresAt: number })[];
  rival: { body: Cell[]; direction: Direction; score: number } | null;
  outcome: string | null;
}

export const POWER_TICKS = 20;
export const PICKUP_CADENCE = 12;
export const PICKUP_TTL = 30;
export const OBSTACLE_CADENCE = 8;
export const OBSTACLE_WARNING = 4;
export const OBSTACLE_TTL = 36;
export const MAX_OBSTACLES = 6;
export const RIVAL_TARGET = 10;
export const RIVAL_CADENCE = 2;
const powers: SnakePower[] = ['slow', 'shield', 'double', 'trim'];
const directions: Direction[] = ['up', 'right', 'down', 'left'];
const vectors: Record<Direction, Cell> = { up: {x:0,y:-1}, right: {x:1,y:0}, down: {x:0,y:1}, left: {x:-1,y:0} };
const opposite: Record<Direction, Direction> = { up:'down', down:'up', left:'right', right:'left' };
const equal = (a: Cell, b: Cell) => a.x === b.x && a.y === b.y;
const includes = (cells: Cell[], cell: Cell) => cells.some(c => equal(c, cell));
const key = (cell: Cell, size: number) => cell.y * size + cell.x;
const inside = (cell: Cell, size: number) => cell.x >= 0 && cell.y >= 0 && cell.x < size && cell.y < size;
const advance = (cell: Cell, direction: Direction): Cell => ({ x: cell.x + vectors[direction].x, y: cell.y + vectors[direction].y });
const grow = (body: Cell[], head: Cell, eating: boolean) => [head, ...(eating ? body : body.slice(0, -1))];
const bodies = (state: Session) => [...state.body, ...(state.rival?.body ?? [])];
const reserved = (state: Session): Cell[] => [...bodies(state), ...state.obstacles, ...(state.food ? [state.food] : []), ...(state.pickup ? [state.pickup] : [])];

// One random draw, then a bounded board scan: even a constant/edge RNG terminates.
function allocate(size: number, occupied: Cell[], rng: () => number, safe = (_cell: Cell) => true): Cell | null {
  const blocked = new Set(occupied.map(c => key(c, size)));
  const count = size * size;
  const value = rng();
  const start = Math.min(count - 1, Math.max(0, Math.floor((Number.isFinite(value) ? value : 0) * count)));
  for (let offset = 0; offset < count; offset++) {
    const index = (start + offset) % count;
    const cell = { x: index % size, y: Math.floor(index / size) };
    if (!blocked.has(index) && safe(cell)) return cell;
  }
  return null;
}

// At most size² cells visited; used for obstacle safety and AI tie-breaking.
function reachable(start: Cell, size: number, occupied: Cell[]): Set<number> {
  const blocked = new Set(occupied.map(c => key(c, size)));
  const seen = new Set<number>();
  if (!inside(start, size)) return seen;
  const queue = [start];
  seen.add(key(start, size));
  for (let i = 0; i < queue.length; i++) {
    for (const direction of directions) {
      const next = advance(queue[i]!, direction), index = key(next, size);
      if (inside(next, size) && !blocked.has(index) && !seen.has(index)) {
        seen.add(index); queue.push(next);
      }
    }
  }
  return seen;
}

function safeObstacle(state: Session, cell: Cell): boolean {
  if (includes(reserved(state), cell) || equal(advance(state.body[0]!, state.pending ?? state.direction), cell)) return false;
  if (state.rival && equal(advance(state.rival.body[0]!, state.rival.direction), cell)) return false;
  const occupied = [...bodies(state), ...state.obstacles, cell];
  for (const head of [state.body[0]!, ...(state.rival ? [state.rival.body[0]!] : [])]) {
    const area = reachable(head, state.size, occupied);
    if (area.size < 3 || (state.food && !area.has(key(state.food, state.size)))) return false;
  }
  return true;
}

function updateObstacles(state: Session, ticks: number): Session['obstacles'] {
  let obstacles = state.obstacles.filter(o => o.expiresAt > ticks);
  // Warnings are non-solid. Cancel rather than activate underneath a moving snake.
  for (const warning of [...obstacles]) {
    if (warning.activeAt > state.ticks && warning.activeAt <= ticks) {
      const others = obstacles.filter(o => o !== warning);
      if (!safeObstacle({ ...state, obstacles: others }, warning)) obstacles = others;
    }
  }
  return obstacles;
}

export function createSession(mode: SnakeMode = 'classic', rng = Math.random): Session {
  let state: Session = { ...createSnake(18, rng), mode, ticks: 0, effects: { slow: 0, shield: false, double: 0 }, pickup: null, obstacles: [], rival: null, outcome: null };
  if (mode === 'classic') return state;
  if (mode === 'rival') state.rival = { body: [{x:13,y:5},{x:14,y:5},{x:15,y:5}], direction:'left', score:0 };
  state.pickup = { ...advance(state.body[0]!, state.direction), type:'slow', expiresAt:PICKUP_TTL };
  state = { ...state, food: null };
  return { ...state, food: allocate(state.size, reserved(state), rng) };
}

export function turnSession(state: Session, direction: Direction): Session {
  return turn(state, direction) as Session;
}
export function snakeScoreKey(mode: SnakeMode, difficulty: SnakeDifficulty): string { return `snake:${mode}:${difficulty}`; }
export function snakeLegacyScoreKey(mode: SnakeMode): string { return mode === 'classic' ? 'snake' : `snake:${mode}`; }
export function isSnakeDifficultyScoreKey(id: string): boolean {
  return SNAKE_MODES.some(mode => SNAKE_DIFFICULTIES.some(difficulty => id === snakeScoreKey(mode,difficulty)));
}
export function isSnakeRivalScoreKey(id: string): boolean {
  return id === snakeLegacyScoreKey('rival') || SNAKE_DIFFICULTIES.some(difficulty => id === snakeScoreKey('rival',difficulty));
}
export function getTickMs(state: Session, basePace: number): number {
  return state.mode !== 'classic' && state.effects.slow > 0 ? basePace * 1.5 : basePace;
}

function rivalIntent(state: Session, playerEating: boolean): { head: Cell; direction: Direction; crash: boolean; eating: boolean } {
  const rival = state.rival!;
  const active = state.obstacles.filter(o => o.activeAt <= state.ticks);
  const playerSolid = playerEating ? state.body : state.body.slice(0, -1);
  const choices = directions.filter(d => d !== opposite[rival.direction]).map(direction => {
    const head = advance(rival.body[0]!, direction);
    const eating = !!state.food && equal(head, state.food);
    const occupied = [...playerSolid, ...(eating ? rival.body : rival.body.slice(0, -1)), ...active];
    const crash = !inside(head, state.size) || includes(occupied, head);
    const distance = state.food ? Math.abs(head.x-state.food.x) + Math.abs(head.y-state.food.y) : 0;
    return {head, direction, eating, crash, distance, space: crash ? 0 : reachable(head, state.size, occupied).size};
  });
  const legal = choices.filter(c => !c.crash).sort((a,b) => a.distance-b.distance || b.space-a.space || Number(b.direction===rival.direction)-Number(a.direction===rival.direction));
  return legal[0] ?? { head:advance(rival.body[0]!, rival.direction), direction:rival.direction, eating:false, crash:true };
}

function finish(state: Session, outcome: string, won = false): Session {
  return { ...state, outcome, status: won ? 'won' : 'lost' };
}

/**
 * All deadlines use simulation ticks; terminal states are immutable no-ops.
 * Resolve simultaneous intents before moving either snake. Crashes freeze both
 * bodies; two crashes are a draw (status lost). A shield rejects only the player's
 * step, then rechecks the rival against the now-stationary player body.
 */
export function tickSession(state: Session, rng = Math.random): Session {
  if (state.status !== 'playing') return state;
  const ticks = state.ticks + 1;
  if (state.mode === 'classic') return { ...tick(state, rng), ticks } as Session;
  const direction = state.pending ?? state.direction;
  let next: Session = {
    ...state, ticks, direction, pending:null,
    effects: { slow:Math.max(0,state.effects.slow-1), shield:state.effects.shield, double:Math.max(0,state.effects.double-1) },
    pickup: state.pickup && state.pickup.expiresAt > ticks ? state.pickup : null,
    obstacles: updateObstacles(state, ticks),
  };
  const head = advance(state.body[0]!, direction);
  const eating = !!state.food && equal(head, state.food);
  const movingRival = !!state.rival && ticks % RIVAL_CADENCE === 0;
  const intent = movingRival ? rivalIntent(next, eating) : null;
  const rivalSolid = state.rival ? (intent && !intent.crash && !intent.eating ? state.rival.body.slice(0,-1) : state.rival.body) : [];
  const solid = [...(eating ? state.body : state.body.slice(0,-1)), ...rivalSolid, ...next.obstacles.filter(o => o.activeAt <= ticks)];
  let playerCrash = !inside(head, state.size) || includes(solid, head);
  let rivalCrash = intent?.crash ?? false;
  const headOn = !!intent && (equal(head,intent.head) || (equal(head,state.rival!.body[0]!) && equal(intent.head,state.body[0]!)));
  if (headOn) { playerCrash = true; rivalCrash = true; }
  let rejected = false;
  if (playerCrash && state.effects.shield) {
    rejected = true; playerCrash = false; next.effects.shield = false;
    if (intent) rivalCrash = intent.crash || includes(state.body, intent.head);
  }
  if (playerCrash || rivalCrash) {
    if (playerCrash && rivalCrash) return finish(next, 'draw');
    return finish(next, playerCrash ? 'player-crash' : 'rival-crash', rivalCrash);
  }
  if (!rejected) {
    next.body = grow(state.body, head, eating);
    const scoreGain = eating ? (state.effects.double > 0 ? 2 : 1) : 0;
    next.score = state.mode === 'rival' ? Math.min(RIVAL_TARGET, next.score + scoreGain) : next.score + scoreGain;
    if (next.pickup && equal(head, next.pickup)) {
      const type = next.pickup.type;
      if (type === 'shield') next.effects.shield = true;
      else if (type === 'trim') next.body = next.body.slice(0, Math.max(3, next.body.length-2));
      else next.effects[type] = POWER_TICKS;
      next.pickup = null;
    }
  }
  if (intent) {
    next.rival = { body:grow(state.rival!.body,intent.head,intent.eating), direction:intent.direction, score:state.rival!.score+(intent.eating ? 1 : 0) };
    // The rival can deny a pickup, but only the player receives its effect.
    if (next.pickup && equal(intent.head,next.pickup)) next.pickup = null;
  }
  if ((!rejected && eating) || intent?.eating) {
    next.food = null;
    // Temporary hazards must not strand the next food in a sealed region.
    // Bodies are excluded by allocation, not by this terrain-only reachability:
    // tails move, while the terrain remains solid for its entire lifetime.
    const area = reachable(next.body[0]!, next.size, next.obstacles);
    const place = () => allocate(next.size, reserved(next), rng, cell => area.has(key(cell, next.size)));
    next.food = place();
    if (!next.food && next.pickup) {
      next.pickup = null; // Food has priority over optional pickups on a packed board.
      next.food = place();
    }
  }
  if (next.rival && (next.score >= RIVAL_TARGET || next.rival.score >= RIVAL_TARGET)) {
    if (next.score >= RIVAL_TARGET && next.rival.score >= RIVAL_TARGET) return finish(next,'draw');
    return finish(next,next.score >= RIVAL_TARGET ? 'player-race' : 'rival-race',next.score >= RIVAL_TARGET);
  }
  if (!next.food) {
    if (!next.rival) return finish(next,'board-filled',true);
    if (next.score === next.rival.score) return finish(next,'draw');
    return finish(next,next.score > next.rival.score ? 'player-board' : 'rival-board',next.score > next.rival.score);
  }
  if (!next.pickup && ticks % PICKUP_CADENCE === 0) {
    const cell = allocate(next.size,reserved(next),rng);
    if (cell) next.pickup = { ...cell, type:powers[Math.floor(ticks/PICKUP_CADENCE)%powers.length]!, expiresAt:ticks+PICKUP_TTL };
  }
  if (next.mode === 'survival' && ticks % OBSTACLE_CADENCE === 0 && next.obstacles.length < MAX_OBSTACLES) {
    const cell = allocate(next.size,reserved(next),rng,candidate=>safeObstacle(next,candidate));
    if (cell) next.obstacles = [...next.obstacles,{ ...cell,activeAt:ticks+OBSTACLE_WARNING,expiresAt:ticks+OBSTACLE_WARNING+OBSTACLE_TTL }];
  }
  return next;
}
