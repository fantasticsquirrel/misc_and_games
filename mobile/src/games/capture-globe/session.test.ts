import { applyCaptureAction, createCaptureGame, resignCapturePlayer, type CaptureMapId, type CaptureState } from '@little-game-hub/game-capture-globe';
import { readSavedGame } from '../session';
import { captureGlobeSessionCodec, type CaptureSeatOption } from './session';

const random={integer:()=>31337},context={commandId:'session',nowMs:1,random};
const seats:CaptureSeatOption[]=[{kind:'human',level:3},{kind:'computer',level:5},{kind:'human',level:1}];
const create=(mapId:CaptureMapId='globe')=>createCaptureGame({mapId,seed:31337},['seat_1','seat_2','seat_3'],{random});
const saved=(state:CaptureState)=>({state,seats,held:true});

test.each(['earth-classic-v1','globe','archipelago','ringlands','ringlands-v2','ringlands-v3','meridian-reach-v1','shattered-reaches-v1'] as const)('roundtrips independently owned %s map state and mixed player policy',mapId=>{
  const raw=JSON.parse(JSON.stringify(saved(create(mapId))));const decoded=captureGlobeSessionCodec.decode(raw)!;
  expect(decoded).toEqual(raw);raw.state.territories[Object.keys(raw.state.territories)[0]!].troops=999;raw.seats[0].kind='computer';
  expect(Object.values(decoded.state.territories).some(territory=>territory.troops===999)).toBe(false);expect(decoded.seats[0]!.kind).toBe('human');
});

test('codec retains forced phase, occupation, resignation, terminal outcome, private cards, deck and RNG continuity',()=>{
  const base=create(),actor='seat_1';
  const deploy=applyCaptureAction(base,actor,{type:'begin-deploy'},context);expect(deploy.accepted).toBe(true);if(!deploy.accepted)return;
  const own=Object.keys(deploy.state.territories).find(id=>deploy.state.territories[id]!.owner===actor)!;
  const placed=applyCaptureAction(deploy.state,actor,{type:'deploy',territoryId:own,troops:deploy.state.reinforcements},context);if(!placed.accepted)throw Error('deploy');
  const attack=placed;expect(attack.state.phase).toBe('attack');
  const fortify=applyCaptureAction(attack.state,actor,{type:'end-attack'},context);if(!fortify.accepted)throw Error('fortify');
  const terminal=resignCapturePlayer(fortify.state,'seat_2',context);expect(terminal.accepted).toBe(true);if(!terminal.accepted)return;
  for(const state of [base,deploy.state,attack.state,fortify.state,terminal.state])expect(captureGlobeSessionCodec.decode(JSON.parse(JSON.stringify(saved(state))))?.state).toEqual(state);
});

test.each([null,{}, {state:create(),seats:[],held:true},{state:create(),seats,held:'yes'},{state:create(),seats:[...seats,{kind:'robot',level:3}],held:false}])('rejects corrupt saves %#',value=>{
  expect(captureGlobeSessionCodec.decode(value)).toBeNull();
});

test('future version rejection and module save isolation leave other session slots untouched',()=>{
  const sessions={chess:{version:1,state:{kept:true}},'capture-globe':{version:2,state:saved(create())}};
  expect(readSavedGame(sessions,captureGlobeSessionCodec)).toBeNull();expect(sessions.chess.state).toEqual({kept:true});
});


test('legacy and classic Earth saves cannot be reinterpreted by changing only their map ID',()=>{
  expect(captureGlobeSessionCodec.decode(saved({...create('globe'),mapId:'earth-classic-v1'}))).toBeNull();
  expect(captureGlobeSessionCodec.decode(saved({...create('earth-classic-v1'),mapId:'globe'}))).toBeNull();
});

test('optional local history identity and revision survive saves without changing legacy decoding',()=>{
  const value={...saved(create()),historyId:'local-match-123',historyRevision:97};
  expect(captureGlobeSessionCodec.decode(value)).toEqual(value);
  for(const invalid of [{...value,historyRevision:-1},{...value,historyRevision:1.5},{...value,historyId:''}])expect(captureGlobeSessionCodec.decode(invalid)).toBeNull();
});
