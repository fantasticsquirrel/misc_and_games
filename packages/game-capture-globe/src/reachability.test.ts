import {applyCaptureAction, CAPTURE_MAX_TROOPS, captureFriendlyReachability, createCaptureGame, type CaptureState} from './index.js';

// Only the public graph and owner field are available: no troops, hands or hints.
const map = [
  {id:'a', adjacent:['b','c','enemy']},
  {id:'b', adjacent:['a','c','d']},
  {id:'c', adjacent:['a','b','d']},
  {id:'d', adjacent:['b','c','unknown']},
  {id:'enemy', adjacent:['a','island']},
  {id:'island', adjacent:['enemy']},
];
const friendly = {owner:'player'};
const owners = {a:friendly,b:friendly,c:friendly,d:friendly,enemy:{owner:'other'},island:friendly};

test('public friendly paths preserve breadth-first order, never include the source and cannot bridge enemies', () => {
  expect(typeof captureFriendlyReachability).toBe('function');
  const before = JSON.stringify({map,owners});
  const reachable = captureFriendlyReachability(map, owners, 'player');
  expect(reachable('a')).toEqual(['b','c','d']);
  expect(reachable('d')).toEqual(['b','c','a']);
  for (const id of ['island','enemy','missing']) expect(reachable(id)).toEqual([]);
  expect(JSON.stringify({map,owners})).toBe(before);
});

test('an absent owner cannot carry a path; a new ownership snapshot can open it', () => {
  const graph = [{id:'a',adjacent:['b']},{id:'b',adjacent:['a','c']},{id:'c',adjacent:['b']}];
  expect(captureFriendlyReachability(graph, {a:friendly,c:friendly}, 'player')('a')).toEqual([]);
  expect(captureFriendlyReachability(graph, owners, 'player')('a')).toEqual(['b','c']);
});

test('final fortification still enforces a distinct destination, reserve, capacity and a friendly path', () => {
  const random = {integer:()=>0};
  const base = createCaptureGame({mapId:'earth-classic-v1', seed:91, firstSeatIndex:0}, ['a','b','c'], {random});
  const territories = Object.fromEntries(Object.keys(base.territories).map(id => [id, {owner:'b',troops:1}]));
  territories.alaska = {owner:'a',troops:4};
  territories.alberta = {owner:'a',troops:CAPTURE_MAX_TROOPS};
  territories.ontario = {owner:'a',troops:1};
  territories.argentina = {owner:'a',troops:1};
  territories.brazil = {owner:'c',troops:1};
  const state: CaptureState = {...base,phase:'fortify',reinforcements:0,territories};
  const fortify = (to:string, troops=1) => applyCaptureAction(state, 'a',
    {type:'fortify',from:'alaska',to,troops}, {random,commandId:'fortify',nowMs:1});
  for (const to of ['alaska','argentina','brazil']) {
    expect(fortify(to)).toMatchObject({accepted:false,rejection:{code:'invalid-fortification'}});
  }
  expect(fortify('ontario',4)).toMatchObject({accepted:false,rejection:{code:'invalid-fortification'}});
  expect(fortify('alberta')).toMatchObject({accepted:false,rejection:{code:'state-limit-reached'}});
  expect(fortify('ontario',3)).toMatchObject({accepted:true,state:{territories:{alaska:{troops:1},ontario:{troops:4}}}});
});
