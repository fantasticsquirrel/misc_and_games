import { advance, createKaleidrift, startRun, resumeRun, startCampaignLevel, startDebugRun, MAX_SHOTS, MAX_ENEMIES, MAX_ENEMY_SHOTS, MAX_PICKUPS, MAX_CREDIT_DROPS, type KaleidriftState } from './engine';
import { CAMPAIGN_ATTACKS, CAMPAIGN_TECH_TREE, createCampaignProgress } from './campaign';
import { ENEMY_KINDS, enemySpec } from './enemies';
import { kaleidriftSessionCodec } from './session';
const json=<T,>(value:T):T=>JSON.parse(JSON.stringify(value));
const input={move:{x:0,y:0},aim:{x:1,y:0}};
const maxProgress={...createCampaignProgress(),credits:71,unlockedAttacks:[...CAMPAIGN_ATTACKS],techRanks:Object.fromEntries(CAMPAIGN_TECH_TREE.map(node=>[node.id,node.costs.length]))};
function rich(mode:'arcade'|'campaign'):KaleidriftState {
  const base=mode==='campaign'?startCampaignLevel(120,maxProgress):startRun(createKaleidrift());
  const weapon={kind:'piercer' as const,durationMs:6000,remainingMs:3456,fireRemainderMs:16};
  return {...base,nextId:100,weaponPhaseMs:1000,fireRemainderMs:32,remainderMs:3,
    enemies:ENEMY_KINDS.map((kind,i)=>({id:i+1,...enemySpec(kind),x:40+i*40,y:50,motionMs:256,...(kind==='charger'?{telegraphMs:400,vx:300,vy:0}:{})})),
    enemyShots:[{id:20,x:40,y:50,vx:180,vy:0,radius:5,remainingMs:1200}],
    shots:[{id:21,x:100,y:100,vx:630,vy:0,radius:4.5,kind:'piercer',damage:1,pierces:2,hitIds:[95],weapon:'piercer'}],
    pickups:mode==='arcade'?[{id:22,x:90,y:150,radius:12,kind:'shield',durationMs:6000,remainingMs:3000}]:[],
    activeWeapon:mode==='arcade'?weapon:null,activeWeapons:mode==='arcade'?[weapon]:[],
    creditDrops:mode==='campaign'?[{id:23,x:80,y:160,radius:10,value:2,remainingMs:2222}]:[],
    shield:mode==='arcade'?{charges:1,maxCharges:1,durationRemainingMs:3333,regenerationRemainingMs:0,regenerationIntervalMs:0}:{charges:1,maxCharges:3,durationRemainingMs:null,regenerationRemainingMs:1234,regenerationIntervalMs:4500},
    arcs:[{id:24,fromX:50,fromY:60,toX:70,toY:80,remainingMs:90}],explosions:[{id:25,x:200,y:200,radius:72,remainingMs:150}],
    campaignFireRemainders:mode==='campaign'?{pulse:16,piercer:21}:{},
  };
}
describe('Polygon Panic snapshot v1',()=>{
  test.each(['arcade','campaign'] as const)('roundtrips %s intro, live combat, terminal and resumes identical simulation',mode=>{
    const initial=createKaleidrift({mode}); const combat=rich(mode);
    const advanced=advance(combat,input,64,()=>0.2);
    const ended=advance({...combat,shield:null,enemies:[{id:26,...enemySpec('glint'),x:combat.player.x,y:combat.player.y}]},input,64,()=>0.2);
    expect(ended.phase).toBe('gameOver');
    for(const state of [initial,combat,advanced,ended]) {
      const raw={state:json(state)},decoded=kaleidriftSessionCodec.decode(raw)!;
      expect(decoded).toEqual({state:{...json(state),phase:state.phase==='playing'?'paused':state.phase}});
      expect(decoded.state.player).not.toBe(raw.state.player);
      expect(decoded.state.attackRanks).not.toBe(raw.state.attackRanks);
      expect(json(advance(resumeRun(decoded.state),input,31,()=>0.7))).toEqual(json(advance(resumeRun(state),input,31,()=>0.7)));
      if(raw.state.shots.length) { (raw.state.shots[0]!.hitIds as number[])?.push(999); expect(decoded.state.shots[0]!.hitIds).not.toContain(999); }
    }
  });
  test('roundtrips every live campaign weapon family through sustained engine steps',()=>{
    let state=startCampaignLevel(120,maxProgress);
    for(let i=0;i<100;i++) {
      state=advance(state,input,64,()=>0.1);
      const decoded=kaleidriftSessionCodec.decode({state:json(state)});
      expect(decoded).not.toBeNull();
      expect(decoded!.state).toEqual({...json(state),phase:state.phase==='playing'?'paused':state.phase});
    }
  });
  test('retains campaign completion references; rejects debug and forged debug config',()=>{
    for(const level of [1,1000]) {
      const state=advance({...startCampaignLevel(level,maxProgress),enemies:[],spawnRemaining:0},input,8,()=>0);
      expect(state.phase).toBe(level===1000?'campaignComplete':'levelComplete');
      expect(kaleidriftSessionCodec.decode({state})).toEqual({state});
    }
    expect(kaleidriftSessionCodec.decode({state:startDebugRun(96)})).toBeNull();
    expect(kaleidriftSessionCodec.decode({state:{...rich('arcade'),debug:{shotLimit:96,elapsedMs:0,spawnedEnemies:0}}})).toBeNull();
    expect(kaleidriftSessionCodec.id).toBe('kaleidrift'); expect(kaleidriftSessionCodec.version).toBe(1);
  });
  test('rejects corrupt required fields, enums, references, IDs, timers, arrays and prototypes',()=>{
    const state=rich('campaign');
    for(const key of Object.keys(state)) { const copy:any=json(state); delete copy[key]; expect(kaleidriftSessionCodec.decode({state:copy})).toBeNull(); }
    const changes:any[]=[{campaignLevel:1001},{mode:'unknown'},{phase:'ready'},{campaignCredits:1000001},{score:NaN},{flux:9},
      {player:{...state.player,x:Infinity}},{attackRanks:{'piercer-count':6}},{campaignWeapons:['pulse','pulse']},
      {campaignFireRemainders:{unknown:0}},{campaignFireRemainders:{pulse:1e9}},{shield:{...state.shield,charges:4}},
      {nextId:2},{enemies:[state.enemies[0],state.enemies[0]]},{enemies:[{...state.enemies[0],kind:'bad'}]},
      {shots:[{...state.shots[0],hitIds:[95,95]}]},{shots:[{...state.shots[0],vx:NaN}]},
      {shots:[{...state.shots[0],hitIds:[100]}]},{spawnRemaining:-1},{remainderMs:1e9},
      ...Object.entries({shots:MAX_SHOTS,enemies:MAX_ENEMIES,enemyShots:MAX_ENEMY_SHOTS,pickups:MAX_PICKUPS,creditDrops:MAX_CREDIT_DROPS,arcs:16,explosions:12}).map(([key,cap])=>({[key]:Array(cap+1).fill({})}))];
    for(const change of changes) expect(kaleidriftSessionCodec.decode({state:{...state,...change}})).toBeNull();
    expect(kaleidriftSessionCodec.decode({state:Object.assign(Object.create({}),state)})).toBeNull();
    expect(kaleidriftSessionCodec.decode({state:{...state,input}})).toBeNull();
    const copy:any=json(state); copy.attackRanks=JSON.parse('{"__proto__":1}'); expect(kaleidriftSessionCodec.decode({state:copy})).toBeNull();
  });
});
