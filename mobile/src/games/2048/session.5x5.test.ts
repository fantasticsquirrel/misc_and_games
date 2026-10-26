import { createGame, isStuck, move, scoreKey2048 } from './engine';
import { codec2048, codec2048Five, codecForSize, settings2048Codec } from './session';
import { readSavedGame } from '../session';

const fresh = () => createGame(() => 0, 5);

test('5x5 uses distinct keys while preserving the original 4x4 codec and score identity', () => {
  expect(codecForSize(4)).toBe(codec2048);
  expect(codecForSize(5)).toBe(codec2048Five);
  expect(codec2048.id).toBe('2048'); expect(codec2048.version).toBe(1);
  expect(codec2048Five.id).toBe('2048-5x5'); expect(codec2048Five.version).toBe(1);
  expect(settings2048Codec.id).toBe('2048-settings'); expect(settings2048Codec.version).toBe(1);
  expect(scoreKey2048(4)).toBe('2048'); expect(scoreKey2048(5)).toBe('2048:5x5');
  expect(codec2048.decode(fresh())).toBeNull();
  expect(codec2048Five.decode(createGame(() => 0))).toBeNull();
});

test('5x5 fresh, moved, continued, terminal and long-tile saves roundtrip with deep ownership', () => {
  const terminal = {board: Array.from({length:25}, (_,i) => (Math.floor(i/5) + i%5) % 2 ? 4 : 2), score: 80, continued: false};
  expect(isStuck(terminal.board)).toBe(true);
  const longTiles = {...fresh(), board: [2 ** 52, ...Array(24).fill(0)], continued: true};
  for (const state of [fresh(), move(fresh(),'left',()=>0), {...fresh(),continued:true}, terminal, longTiles]) {
    const saved = JSON.parse(JSON.stringify(state));
    const decoded = codec2048Five.decode(saved)!;
    expect(decoded).toEqual(state);
    expect(decoded).not.toBe(saved); expect(decoded.board).not.toBe(saved.board);
    expect(move(decoded,'right',()=>0)).toEqual(move(state,'right',()=>0));
  }
});

test('two session envelopes load independently and an unsupported 5x5 version cannot disturb 4x4', () => {
  const four = createGame(() => 0);
  const five = {...fresh(), score: 400};
  const sessions = {
    [codec2048.id]: {version: 1, state: four},
    [codec2048Five.id]: {version: 1, state: five},
    [settings2048Codec.id]: {version: 1, state: {size: 5}},
  };
  expect(readSavedGame(sessions,codec2048)).toEqual(four);
  expect(readSavedGame(sessions,codec2048Five)).toEqual(five);
  expect(readSavedGame(sessions,settings2048Codec)).toEqual({size:5});
  sessions[codec2048Five.id]!.version = 99;
  expect(readSavedGame(sessions,codec2048Five)).toBeNull();
  expect(readSavedGame(sessions,codec2048)).toEqual(four);
});

test.each([NaN, Infinity, -Infinity, -1, 1, 3, 2 ** 52-1, 2 ** 53, '2', null])('5x5 rejects malformed tile %s', tile => {
  expect(codec2048Five.decode({...fresh(),board:[tile,...Array(24).fill(0)]})).toBeNull();
});

test.each([NaN, Infinity, -Infinity, -1, 1.5, 2 ** 53, '0', null])('5x5 rejects malformed score %s', score => {
  expect(codec2048Five.decode({...fresh(),score})).toBeNull();
});

test.each([0, 16, 24, 26, 36])('5x5 rejects board length %i', length => {
  expect(codec2048Five.decode({...fresh(),board:Array(length).fill(0)})).toBeNull();
});

test('5x5 rejects sparse arrays, missing fields, extras, prototypes and accessor payloads without invoking them', () => {
  const sparse = Array(25); sparse[0] = 2;
  for (const value of [null, [], {}, {...fresh(),board:sparse}, {...fresh(),continued:1},
    {...fresh(),size:5}, {...fresh(),onMove:()=>{}}, Object.assign(Object.create({inherited:true}),fresh()),
    JSON.parse('{"__proto__":{},"board":[],"score":0,"continued":false}')]) {
    expect(codec2048Five.decode(value)).toBeNull();
  }
  for (const key of ['board','score','continued']) {
    const value: Record<string,unknown> = fresh() as unknown as Record<string,unknown>;
    delete value[key]; expect(codec2048Five.decode(value)).toBeNull();
  }
  const getScore = jest.fn(() => 0);
  const accessor = fresh(); Object.defineProperty(accessor,'score',{get:getScore});
  expect(codec2048Five.decode(accessor)).toBeNull(); expect(getScore).not.toHaveBeenCalled();
  const getTile = jest.fn(() => 2);
  const tileAccessor = fresh(); Object.defineProperty(tileAccessor.board,'0',{get:getTile});
  expect(codec2048Five.decode(tileAccessor)).toBeNull(); expect(getTile).not.toHaveBeenCalled();
});

test('5x5 never inherits required fields from Object.prototype', () => {
  Object.defineProperty(Object.prototype,'score',{value:0,configurable:true});
  try { expect(codec2048Five.decode({board:fresh().board,continued:false})).toBeNull(); }
  finally { delete (Object.prototype as {score?:number}).score; }
});

test.each([4,5] as const)('board-size preference %i roundtrips as an owned strict object', size => {
  const value = {size};
  const decoded = settings2048Codec.decode(value);
  expect(decoded).toEqual(value); expect(decoded).not.toBe(value);
});

test.each([undefined, null, [], {}, {size:0}, {size:6}, {size:'5'}, {size:NaN}, {size:5.5}, {size:5,extra:true}])('rejects malformed board-size preference %j', value => {
  expect(settings2048Codec.decode(value)).toBeNull();
});

test('settings reject prototype, accessors and unsupported envelopes without touching game saves', () => {
  const getSize = jest.fn(() => 5);
  const value = {}; Object.defineProperty(value,'size',{get:getSize,enumerable:true});
  expect(settings2048Codec.decode(value)).toBeNull(); expect(getSize).not.toHaveBeenCalled();
  expect(settings2048Codec.decode(Object.create({size:5}))).toBeNull();
  const four = createGame(() => 0);
  const sessions = {[codec2048.id]:{version:1,state:four},[settings2048Codec.id]:{version:99,state:{size:5}}};
  expect(readSavedGame(sessions,settings2048Codec)).toBeNull();
  expect(readSavedGame(sessions,codec2048)).toEqual(four);
});
