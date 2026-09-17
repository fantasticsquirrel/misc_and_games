import { advance, createKaleidrift, startCampaignLevel, pauseRun, restartRun, MAX_SHOTS, BOARD_WIDTH, BOARD_HEIGHT, SHOT_SPEED, type KaleidriftState } from './engine';
import { CAMPAIGN_ATTACKS, campaignWeaponSpec, createCampaignProgress, type CampaignAttack } from './campaign';
import { enemySpec } from './enemies';
const aim={move:{x:0,y:0},aim:{x:1,y:0}};
function progress(attacks:readonly CampaignAttack[],ranks:Record<string,number>={}) {
  return {...createCampaignProgress(),unlockedAttacks:attacks,techRanks:{...Object.fromEntries(attacks.filter(a=>a!=='pulse').map(a=>[`${a}-unlock`,1])),...ranks}};
}
function armed(attacks:readonly CampaignAttack[],ranks:Record<string,number>={}):KaleidriftState {
  return {...startCampaignLevel(1,progress(attacks,ranks)),spawnRemaining:1,spawnRemainderMs:-100000,player:{x:40,y:270,radius:11}};
}
function tick(state:KaleidriftState,ms:number,input=aim) {for(let t=0;t<ms;t+=8)state=advance(state,input,8,()=>.99);return state;}
test.each(CAMPAIGN_ATTACKS.filter(k=>!['pulse','orbital','arc'].includes(k)))('%s fires in addition to Pulse at independent slow cadence', kind=>{
 const p=progress(['pulse',kind]); const interval=campaignWeaponSpec(p,kind).intervalMs;
 let state=tick(armed(['pulse',kind]),Math.ceil(interval/8)*8-8);
 expect(state.shots.some(s=>s.weapon===kind)).toBe(false);
 state=tick(state,8);
 expect(state.shots.filter(s=>s.weapon===kind)).toHaveLength(campaignWeaponSpec(p,kind).projectileCount);
 expect(state.primaryAttack).toBe('pulse');
 expect(state.shots.some(s=>s.weapon==='pulse')).toBe(true);
});
test.each(CAMPAIGN_ATTACKS.filter(k=>!['arc','orbital'].includes(k)))('%s count and speed upgrades change actual volleys independently',kind=>{
 const ranks={[`${kind}-count`]:5,[`${kind}-speed`]:10};
 const p=progress(kind==='pulse'?['pulse']:['pulse',kind],ranks);
 const interval=campaignWeaponSpec(p,kind).intervalMs;
 const state=tick(armed(p.unlockedAttacks,ranks),Math.ceil(interval/8)*8);
 expect(state.shots.filter(s=>s.weapon===kind)).toHaveLength(campaignWeaponSpec(p,kind).projectileCount);
 expect(state.shots.filter(s=>s.weapon===kind).every(s=>(s.damage??1)===(kind==='rocket'?2:1))).toBe(true);
});
test('Arc count adds local chained hits without replacing Pulse',()=>{
 const base=armed(['pulse','arc'],{'arc-count':5,'arc-speed':10});
 const enemies=Array.from({length:8},(_,i)=>({id:100+i,kind:'glint' as const,x:120+i*70,y:270,radius:4,hp:50,speed:0,score:1}));
 const state=tick({...base,enemies},136);
 expect(state.arcs).toHaveLength(8);
 expect(state.shots.some(s=>s.weapon==='pulse')).toBe(true);
});
test('Orbital count and cadence affect contact damage and preserve Pulse',()=>{
 const base=armed(['pulse','orbital'],{'orbital-count':5,'orbital-speed':10});
 const angle=72/240+Math.PI*2*7/8;
 const target={id:100,kind:'glint' as const,x:base.player.x+Math.cos(angle)*42,y:base.player.y+Math.sin(angle)*42,radius:2,hp:20,speed:0,score:1};
 const before=tick({...base,enemies:[target]},64,{move:{x:0,y:0},aim:{x:0,y:0}});
 expect(before.enemies[0]?.hp).toBe(20);
 const after=tick(before,8,{move:{x:0,y:0},aim:{x:0,y:0}});
 expect(after.enemies[0]?.hp).toBe(19);
 expect(tick(armed(['pulse','orbital']),120).shots.some(s=>s.weapon==='pulse')).toBe(true);
});
test('all permanent families survive expiry windows, pause and restart without temporary drops',()=>{
 let state=armed(CAMPAIGN_ATTACKS);
 state=tick(state,11000);
 expect(state.campaignWeapons).toEqual(CAMPAIGN_ATTACKS);
 expect(state.activeWeapons).toEqual([]);expect(state.pickups).toEqual([]);
 const paused=pauseRun(state);expect(tick(paused,400)).toBe(paused);
 const restarted=restartRun(state);expect(restarted.campaignWeapons).toEqual(CAMPAIGN_ATTACKS);
 expect(restarted.campaignFireRemainders).toEqual({});
});
test.each([0, Math.PI / 2, Math.PI, -Math.PI / 4])('Rapid has a separate parallel lane at aim %s without moving Pulse', angle => {
 const input={move:{x:0,y:0},aim:{x:Math.cos(angle),y:Math.sin(angle)}};
 for(let rank=0;rank<=5;rank++) {
  const ranks={'pulse-count':rank,'rapid-count':rank};
  const base={...armed(['pulse','rapid'],ranks),player:{x:390,y:270,radius:11}};
  const combined=tick(base,240,input);
  const pulseOnly=tick({...base,campaignWeapons:['pulse']},240,input);
  const pulses=combined.shots.filter(s=>s.weapon==='pulse');
  expect(pulses.map(({id,...s})=>s)).toEqual(pulseOnly.shots.map(({id,...s})=>s));
  const latest=pulses.slice(-(rank+1));
  const rapid=combined.shots.filter(s=>s.weapon==='rapid');
  expect(rapid).toHaveLength(rank+1);
  rapid.forEach((shot,index)=>{
   const pulse=latest[index]!;
   const separation=Math.hypot(shot.x-pulse.x,shot.y-pulse.y);
   expect(separation).toBeGreaterThanOrEqual(9);
   expect(separation).toBeLessThanOrEqual(11);
   expect((shot.x-pulse.x)*shot.vx+(shot.y-pulse.y)*shot.vy).toBeCloseTo(0);
   expect(shot.vx).toBe(pulse.vx);expect(shot.vy).toBe(pulse.vy);
   expect(Math.hypot(shot.vx,shot.vy)).toBeCloseTo(SHOT_SPEED);
   expect(shot.damage).toBe(1);
  });
 }
});
test.each([
 [11,270,0,-1], [BOARD_WIDTH-11,270,0,1], [390,11,1,0], [390,BOARD_HEIGHT-11,-1,0],
])('Rapid lane stays visible when firing parallel to edge (%s,%s)',(x,y,ax,ay)=>{
 const state=tick({...armed(['pulse','rapid']),player:{x,y,radius:11}},240,{move:{x:0,y:0},aim:{x:ax,y:ay}});
 const rapid=state.shots.find(s=>s.weapon==='rapid')!;
 expect(rapid).toBeDefined();
 expect(rapid.x-rapid.radius).toBeGreaterThanOrEqual(0);
 expect(rapid.x+rapid.radius).toBeLessThanOrEqual(BOARD_WIDTH);
 expect(rapid.y-rapid.radius).toBeGreaterThanOrEqual(0);
 expect(rapid.y+rapid.radius).toBeLessThanOrEqual(BOARD_HEIGHT);
});
test('Rapid adds real damage on its own unchanged 240ms clock without accelerating Pulse',()=>{
 const p=progress(['pulse','rapid']);
 expect(campaignWeaponSpec(p,'pulse').intervalMs).toBe(120);
 expect(campaignWeaponSpec(p,'rapid').intervalMs).toBe(240);
 const base=armed(['pulse','rapid']);
 const enemy={id:1000,kind:'glint' as const,x:120,y:270,radius:14,hp:100,speed:0,score:1};
 const together=tick({...base,enemies:[enemy]},720);
 const alone=tick({...base,campaignWeapons:['pulse'],enemies:[enemy]},720);
 expect(alone.enemies[0]!.hp).toBe(95);
 expect(together.enemies[0]!.hp).toBe(93);
 expect(together.campaignFireRemainders).toEqual({pulse:0,rapid:0});
});
test('maxed all-family combat remains bounded and every projectile family gets firing capacity',()=>{
 const ranks=Object.fromEntries(CAMPAIGN_ATTACKS.flatMap(a=>[[`${a}-count`,5],[`${a}-speed`,10]]));
 let state=armed(CAMPAIGN_ATTACKS,ranks);const seen=new Set<string>();
 for(let i=0;i<250;i++){state=tick(state,8);for(const s of state.shots)if(s.weapon)seen.add(s.weapon);expect(state.shots.length).toBeLessThanOrEqual(MAX_SHOTS);}
 for(const a of CAMPAIGN_ATTACKS.filter(a=>a!=='arc'&&a!=='orbital'))expect(seen.has(a)).toBe(true);
});

const projectileFamilies=CAMPAIGN_ATTACKS.filter(a=>a!=='arc'&&a!=='orbital');
const maxRanks=Object.fromEntries(CAMPAIGN_ATTACKS.flatMap(a=>[[`${a}-count`,5],[`${a}-speed`,10]]));
function fullArsenal():KaleidriftState {
 return {...armed(CAMPAIGN_ATTACKS,maxRanks),player:{x:BOARD_WIDTH/2,y:BOARD_HEIGHT/2,radius:11}};
}
test('full arsenal delivers actual damage to a real-HP tank at 240 units under the 96-shot cap',()=>{
 let state=fullArsenal(); let damage=0;
 for(let t=0;t<12800;t+=8) {
  if(!state.enemies.length) state={...state,enemies:[{...enemySpec('juggernaut'),id:100000+t,x:state.player.x+240,y:state.player.y,speed:0}]};
  const hp=state.enemies[0]!.hp;
  state=tick(state,8);
  damage+=hp-(state.enemies[0]?.hp??0);
  expect(state.shots.length).toBeLessThanOrEqual(96);
 }
 expect(MAX_SHOTS).toBe(96);
 expect(damage).toBeGreaterThan(0);
});
test('full arsenal never evicts in-flight shots before collision, expiry or the board edge',()=>{
 let state=fullArsenal();
 for(let t=0;t<2400;t+=8) {
  const before=state; state=tick(state,8);
  const survivingIds=new Set(state.shots.map(s=>s.id));
  for(const s of before.shots) {
   const x=s.x+s.vx*.008,y=s.y+s.vy*.008;
   const alive=s.kind==='laser'?(s.lifeMs??0)>8:x>=-s.radius&&x<=BOARD_WIDTH+s.radius&&y>=-s.radius&&y<=BOARD_HEIGHT+s.radius;
   if(alive) expect({weapon:s.weapon,id:s.id,retained:survivingIds.has(s.id)}).toEqual({weapon:s.weapon,id:s.id,retained:true});
  }
 }
});
test.each(projectileFamilies)('full arsenal retains %s to its full useful reach and it delivers damage',family=>{
 let state=fullArsenal(); let delivered=false;
 for(let t=0;t<2400&&!delivered;t+=8) {
  state=tick(state,8);
  // Lasers have a 150-unit ray, not a travelling 240-unit projectile.
  const shot=state.shots.find(s=>s.weapon===family&&(s.kind==='laser'?(s.lifeMs??130)<=10:Math.hypot(s.x-state.player.x,s.y-state.player.y)>=240));
  if(!shot) continue;
  const angle=shot.angle??0;
  const target={...enemySpec('juggernaut'),id:100000,speed:0,
   x:shot.kind==='laser'?shot.x+Math.cos(angle)*140:shot.x+shot.vx*.008,
   y:shot.kind==='laser'?shot.y+Math.sin(angle)*140:shot.y+shot.vy*.008};
  // Attribute a retained shot's real collision without damage from other families.
  const hit=tick({...state,shots:[shot],enemies:[target]},8,{move:{x:0,y:0},aim:{x:0,y:0}});
  delivered=(hit.enemies[0]?.hp??0)<target.hp;
 }
 expect(delivered).toBe(true);
});
test('full arsenal admits complete volleys, including all 13 Nova sectors, without partial fans',()=>{
 let state=fullArsenal(); const seen=new Set<CampaignAttack>();
 for(let t=0;t<2400;t+=8) {
  const previous=new Set(state.shots.map(s=>s.id)); state=tick(state,8);
  const newShots=state.shots.filter(s=>!previous.has(s.id));
  for(const family of projectileFamilies) {
   const emitted=newShots.filter(s=>s.weapon===family);
   if(!emitted.length) continue;
   seen.add(family);
   expect({family,count:emitted.length}).toEqual({family,count:campaignWeaponSpec(progress(CAMPAIGN_ATTACKS,maxRanks),family).projectileCount});
  }
 }
 expect([...seen].sort()).toEqual([...projectileFamilies].sort());
});
test('low-load family clocks and volley counts remain unchanged',()=>{
 let state={...armed(CAMPAIGN_ATTACKS),player:{x:BOARD_WIDTH/2,y:BOARD_HEIGHT/2,radius:11}};
 const emitted=Object.fromEntries(projectileFamilies.map(f=>[f,0]));
 for(let t=0;t<960;t+=8) {
  const previous=new Set(state.shots.map(s=>s.id)); state=tick(state,8);
  for(const shot of state.shots) if(!previous.has(shot.id)) emitted[shot.weapon!]!++;
 }
 for(const family of projectileFamilies) {
  const spec=campaignWeaponSpec(progress(CAMPAIGN_ATTACKS),family);
  expect(emitted[family]).toBe(Math.floor(960/spec.intervalMs)*spec.projectileCount);
  expect(state.campaignFireRemainders[family]).toBe(960%spec.intervalMs);
 }
});
test('full-arsenal admission is deterministic and does not mutate the input snapshot',()=>{
 const state=fullArsenal(); const snapshot=JSON.stringify(state);
 const first=tick(state,2400);
 expect(tick(state,2400)).toEqual(first);
 expect(JSON.stringify(state)).toBe(snapshot);
 for(const family of projectileFamilies) {
  const spec=campaignWeaponSpec(progress(CAMPAIGN_ATTACKS,maxRanks),family);
  expect(first.campaignFireRemainders[family]).toBe(2400%spec.intervalMs);
 }
});
