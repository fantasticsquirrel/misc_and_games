import { readSavedGame, type GameSessionCodec, type StoredGameSessions } from './session';

const codec:GameSessionCodec<{cells:number[]}>= {
  id:'example',version:1,
  decode(value) {
    const cells=(value as {cells?:unknown}|null)?.cells;
    return Array.isArray(cells)&&cells.every(n=>Number.isSafeInteger(n))?{cells:[...cells]}:null;
  },
};
test('restores a matching module snapshot with owned data',()=>{
  const sessions:StoredGameSessions={example:{version:1,state:{cells:[1,2]}}};
  const restored=readSavedGame(sessions,codec);
  expect(restored).toEqual({cells:[1,2]});
  restored!.cells[0]=9;
  expect(sessions.example!.state).toEqual({cells:[1,2]});
});
test('missing, malformed or unsupported sessions fail locally',()=>{
  expect(readSavedGame({},codec)).toBeNull();
  expect(readSavedGame({example:{version:2,state:{cells:[1]}}},codec)).toBeNull();
  expect(readSavedGame({example:{version:1,state:{cells:['bad']}}},codec)).toBeNull();
  expect(readSavedGame({other:{version:1,state:{cells:[1]}}},codec)).toBeNull();
});
test('decoder failure cannot crash hydration or read another game',()=>{
  const sessions={example:{version:1,state:{cells:[1]}},other:{version:1,state:{cells:[2]}}};
  expect(readSavedGame(sessions,{...codec,decode(){throw Error('corrupt');}})).toBeNull();
  expect(readSavedGame(sessions,{...codec,id:'other'})).toEqual({cells:[2]});
  expect(sessions.example.state).toEqual({cells:[1]});
});
test('prototype properties are never game sessions',()=>{
  const sessions=Object.create({example:{version:1,state:{cells:[42]}}});
  expect(readSavedGame(sessions,codec)).toBeNull();
});
