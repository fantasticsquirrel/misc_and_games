import { advance, createKaleidrift, startCampaignLevel, pauseRun, restartRun, MAX_SHOTS, type KaleidriftState } from './engine';
import { CAMPAIGN_ATTACKS, campaignWeaponSpec, createCampaignProgress, type CampaignAttack } from './campaign';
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
test('maxed all-family combat remains bounded and every projectile family gets firing capacity',()=>{
 const ranks=Object.fromEntries(CAMPAIGN_ATTACKS.flatMap(a=>[[`${a}-count`,5],[`${a}-speed`,10]]));
 let state=armed(CAMPAIGN_ATTACKS,ranks);const seen=new Set<string>();
 for(let i=0;i<250;i++){state=tick(state,8);for(const s of state.shots)if(s.weapon)seen.add(s.weapon);expect(state.shots.length).toBeLessThanOrEqual(MAX_SHOTS);}
 for(const a of CAMPAIGN_ATTACKS.filter(a=>a!=='arc'&&a!=='orbital'))expect(seen.has(a)).toBe(true);
});
