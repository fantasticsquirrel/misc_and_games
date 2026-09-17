#!/usr/bin/env node
/** Deterministic engine audit; production is read-only. No app build/network. */
'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const args=process.argv.slice(2), opt=(name,fallback)=>{const i=args.indexOf(name);return i<0?fallback:args[i+1]};
const root=path.resolve(opt('--repo',process.cwd()));
const out=path.resolve(opt('--out',path.join(root,'evidence/balance/current')));
const durationMs=Number(opt('--duration-ms','12800'));
assert.ok(durationMs>=1600&&durationMs%8===0,'duration must be >=1600 and a multiple of 8');
const ts=require(require.resolve('typescript',{paths:[root,path.join(root,'mobile')]}));
const srcdir=path.join(root,'mobile/src/games/kaleidrift');
const names=['engine','campaign','campaignVolley','enemies'];
const sources=Object.fromEntries(names.map(n=>[n,fs.readFileSync(path.join(srcdir,n+'.ts'),'utf8')]));
const hash=s=>crypto.createHash('sha256').update(s).digest('hex');
const sourceHashes=Object.fromEntries(names.map(n=>[n,hash(sources[n])]));
function replaceOnce(s,a,b){assert.equal(s.split(a).length,2,'observer anchor drift: '+a);return s.replace(a,b)}
function compile({instrument=true,uncapped=false}={}){
 const cache={};
 function load(n){if(cache[n])return cache[n].exports;let text=sources[n];
  if(n==='engine'){
   if(uncapped)text=replaceOnce(text,'export const MAX_SHOTS = 96;','export const MAX_SHOTS = 100000;');
   if(instrument){
    text=replaceOnce(text,'function addShot(world: World, angle: number, options: Partial<Shot> = {}) {','function addShotImpl(world: World, angle: number, options: Partial<Shot> = {}) {');
    text=replaceOnce(text,'function damageEnemyAt(world: World, index: number, damage: number, rng: () => number) {','function damageEnemyAtImpl(world: World, index: number, damage: number, rng: () => number) {');
    text=replaceOnce(text,'for (const original of world.shots) {','for (const original of world.shots) {\n auditWeapon = original.weapon ?? (original as any).__auditFamily ?? original.kind ?? "pulse";');
    text=replaceOnce(text,'function fireArc(world: World, rng: () => number, damage = 1, links = 3) {','function fireArc(world: World, rng: () => number, damage = 1, links = 3) {\n auditWeapon="arc"; auditHook?.({type:"effectFire",weapon:"arc",count:links});');
    text=replaceOnce(text,'function applyOrbitals(world: World, rng: () => number) {','function applyOrbitals(world: World, rng: () => number) {\n auditWeapon="orbital";');
    text=replaceOnce(text,'const baseAngle = world.weaponPhaseMs / 240;','auditHook?.({type:"effectFire",weapon:"orbital",count});\n const baseAngle = world.weaponPhaseMs / 240;');
    text=replaceOnce(text,'function fireWeapon(world: World, weapon: PowerUpKind | CampaignAttack, aim: Vec, rng: () => number, rank = 0) {','function fireWeapon(world: World, weapon: PowerUpKind | CampaignAttack, aim: Vec, rng: () => number, rank = 0) {\n auditWeapon=weapon;');
    text+=`\nlet auditWeapon:string='unknown'; let auditHook:((e:any)=>void)|null=null;
export function setAuditHook(h:((e:any)=>void)|null){auditHook=h;}
function damageEnemyAt(world:World,index:number,damage:number,rng:()=>number){
 const target=world.enemies[index]; const result=damageEnemyAtImpl(world,index,damage,rng);
 if(target)auditHook?.({type:'damage',weapon:auditWeapon,id:target.id,amount:Math.min(target.hp,damage),raw:damage,killed:result});return result;
}
function addShot(world:World,angle:number,options:Partial<Shot>={}){
 const before=auditHook&&world.shots.length>=MAX_SHOTS?[...world.shots]:[]; const next=world.nextId;
 addShotImpl(world,angle,options); const weapon=options.weapon??auditWeapon;
 const admitted=world.nextId>next; if(admitted&&world.mode==='arcade')(world.shots.at(-1) as any).__auditFamily=weapon;
 auditHook?.({type:'shot',weapon,admitted,damage:options.damage??1});
 if(before.length){const ids=new Set(world.shots.map(s=>s.id));for(const shot of before)if(!ids.has(shot.id))auditHook?.({type:'eviction',weapon:shot.weapon??'pulse',radius:Math.hypot(shot.x-world.player.x,shot.y-world.player.y)});}
}\n`;
   }
  }
  const result=ts.transpileModule(text,{fileName:n+'.ts',reportDiagnostics:true,compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,strict:true}});
  assert.ok(!result.diagnostics?.some(d=>d.category===ts.DiagnosticCategory.Error),'TS syntax diagnostics');
  const m={exports:{}};cache[n]=m;
  const req=s=>{assert.ok(s.startsWith('./'),'unexpected external dependency '+s);return load(s.slice(2))};
  vm.runInThisContext('(function(require,module,exports){'+result.outputText+'\n})',{filename:n+'.compiled.cjs'})(req,m,m.exports);return m.exports;
 }
 return Object.fromEntries(names.map(n=>[n,load(n)]));
}
const api=compile(),normal=compile({instrument:false}),control=compile({uncapped:true});
const E=api.engine,C=api.campaign,N=api.enemies,F=C.CAMPAIGN_ATTACKS;
const scenes=['tank-close','tank-mid','cluster-close','cluster-mid','spread-close','spread-mid'];
function rng(seed=1729){return()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296}}
const round=x=>Math.round(x*10000)/10000;
function ranksFor(families,rank,count){return Object.fromEntries(families.flatMap(f=>[[f+'-speed',rank],[f+'-count',count]]))}
function geometry(scene,engine){const d=scene.endsWith('close')?60:240,p={x:engine.BOARD_WIDTH/2,y:engine.BOARD_HEIGHT/2};
 const points=scene.startsWith('tank')?[[d,0]]:scene.startsWith('cluster')?[[d,0],[d+18,-24],[d+18,24],[d+42,-12],[d+42,12]]:[-Math.PI/2,-Math.PI/4,0,Math.PI/4,Math.PI/2].map(a=>[Math.cos(a)*d,Math.sin(a)*d]);
 return points.map(([x,y])=>({x:p.x+x,y:p.y+y,kind:scene.startsWith('tank')?'juggernaut':'glint'}));
}
function measure({family='pulse',rank=0,count=0,scene='tank-mid',loadout='isolated',mode='campaign',duration=durationMs,customRanks=null},module=api,includeState=false){
 const e=module.engine,n=module.enemies;
 const families=loadout==='arsenal'?[...F]:loadout==='pulse+family'?[...new Set(['pulse',family])]:[family];
 const ranks=customRanks??ranksFor(loadout==='arsenal'?F:[family],rank,count);
 let state=e.createKaleidrift({mode,campaignLevel:1,campaignWeapons:families,attackRanks:ranks});
 // Isolated families deliberately remove mandatory Pulse for attribution only.
 state={...state,phase:'playing',campaignWeapons:families,spawnRemaining:0,nextId:1000};
 if(mode==='arcade'){state.primaryAttack='orbital';state.activeWeapons=[{kind:family,durationMs:duration+1000,remainingMs:duration+1000,fireRemainderMs:0}];}
 const slots=geometry(scene,e);let nextEnemy=1000000;
 const spawn=slot=>({...n.enemySpec(slot.kind),...slot,id:nextEnemy++,speed:0});
 state.enemies=slots.map(spawn);
 let tick=0,damage=0,rawDamage=0,kills=0,firstKillMs=null,maxLiveShots=0,capFrames=0;
 const byWeapon={},ensure=w=>byWeapon[w]??(byWeapon[w]={damage:0,rawDamage:0,shotsAttempted:0,shotsAdmitted:0,effectActivations:0,effectUnits:0,evictions:0,evictionRadiusSum:0,evictionRadiusMax:0});
 if(e.setAuditHook)e.setAuditHook(event=>{const b=ensure(event.weapon);if(event.type==='damage'){damage+=event.amount;rawDamage+=event.raw;b.damage+=event.amount;b.rawDamage+=event.raw;if(event.killed){kills++;firstKillMs??=tick;}}
  else if(event.type==='shot'){b.shotsAttempted++;if(event.admitted)b.shotsAdmitted++;}
  else if(event.type==='effectFire'){b.effectActivations++;b.effectUnits+=event.count;}
  else if(event.type==='eviction'){b.evictions++;b.evictionRadiusSum+=event.radius;b.evictionRadiusMax=Math.max(b.evictionRadiusMax,event.radius);}});
 const random=rng();
 for(tick=8;tick<=duration;tick+=8){
  // Restore killed targets next step with NEW IDs; real HP/collision/damage remains intact.
  state={...state,phase:'playing',spawnRemaining:0};
  const previous=state.enemies;
  state=e.advance(state,{move:{x:0,y:0},aim:{x:1,y:0}},8,random);
  assert.notEqual(state.phase,'gameOver','fixture accidentally touched player');
  maxLiveShots=Math.max(maxLiveShots,state.shots.length);if(state.shots.length>=e.MAX_SHOTS)capFrames++;
  const ids=new Set(state.enemies.map(x=>x.id));
  state.enemies=previous.map((enemy,i)=>ids.has(enemy.id)?state.enemies.find(x=>x.id===enemy.id):spawn(slots[i]));
 }
 if(e.setAuditHook)e.setAuditHook(null);
 const result={family,rank,count,scene,loadout,mode,durationMs:duration,damage,rawDamage,dps:round(damage*1000/duration),kills,firstKillMs,maxLiveShots,capFrames,byWeapon:Object.fromEntries(Object.entries(byWeapon).map(([w,b])=>[w,{...b,evictionRadiusMean:b.evictions?round(b.evictionRadiusSum/b.evictions):null,evictionRadiusMax:round(b.evictionRadiusMax)}]))};
 if(includeState)result.finalState=state;
 return result;
}
const contract=[];
for(const f of F)for(const rank of [0,6,10])for(const count of [0,5]){
 const s=C.campaignWeaponSpecFromRanks(f,ranksFor([f],rank,count)),base=C.campaignWeaponSpecFromRanks(f,{});
 const interval=f==='pulse'?120-rank*8:C.arcadeWeaponIntervalMs(f)*({0:4,6:1,10:0.5}[rank]);
 contract.push({family:f,rank,count,...s,pass:s.intervalMs===interval&&s.projectileCount===base.projectileCount+count});
}
const measurements=[];
for(const f of F)for(const rank of [0,6,10])for(const count of [0,5])for(const scene of scenes){
 measurements.push(measure({family:f,rank,count,scene}));
 if(f!=='pulse')measurements.push(measure({family:f,rank,count,scene,loadout:'pulse+family'}));
}
for(const rank of [0,6,10])for(const count of [0,5])for(const scene of scenes)measurements.push(measure({rank,count,scene,loadout:'arsenal'}));
const capControls=scenes.map(scene=>({scene,capped:measure({rank:10,count:5,scene,loadout:'arsenal'}),uncappedDiagnostic:measure({rank:10,count:5,scene,loadout:'arsenal'},control)}));
const marginals=[];
for(const family of F)for(const scene of ['tank-mid','cluster-close']){
 for(let count=0;count<=5;count++)marginals.push(measure({family,scene,rank:6,count}));
 for(let rank=0;rank<=10;rank++)marginals.push(measure({family,scene,rank,count:0}));
}
const spinParity=scenes.map(scene=>({scene,arcade:measure({family:'spinLaser',scene,mode:'arcade',rank:6}),campaign:measure({family:'spinLaser',scene,rank:6})}));
const rapidOverlap=[0,6,10].map(rank=>({rank,pulse:C.campaignWeaponSpecFromRanks('pulse',ranksFor(['pulse'],rank,5)),rapid:C.campaignWeaponSpecFromRanks('rapid',ranksFor(['rapid'],rank,5)),patternEqual:JSON.stringify(api.campaignVolley.campaignVolley('pulse',6,0,0,E.SHOT_SPEED).map(s=>({angle:s.angle,kind:s.options.kind,damage:s.options.damage})))===JSON.stringify(api.campaignVolley.campaignVolley('rapid',6,0,0,E.SHOT_SPEED).map(s=>({angle:s.angle,kind:s.options.kind,damage:s.options.damage})))}));
const milestones=[];let total=0,projected=0,splitTotal=0,splitProjected=0;
const progression=[];
for(let level=1;level<=1000;level++){
 const s=C.campaignLevelSpec(level),w=N.enemySpawnWeights('campaign',level),sum=Object.values(w).reduce((a,b)=>a+b,0),split=2*w.prism/sum;
 const current=s.enemyCount*s.currencyDropChance*(s.currencyValue+C.CAMPAIGN_CURRENCY_BONUS_CHANCE);
 const future=Math.ceil(s.enemyCount*1.25)*s.currencyDropChance*(s.currencyValue+C.CAMPAIGN_CURRENCY_BONUS_CHANCE);
 total+=current;projected+=future;splitTotal+=current*(1+split);splitProjected+=future*(1+split);
 progression.push({level,total,projected,splitTotal,splitProjected});
 if([1,3,5,8,10,20,30,50,100,250,1000].includes(level))milestones.push({level,enemyCount:s.enemyCount,projectedEnemyCount:Math.ceil(s.enemyCount*1.25),baseExpected:round(total),projectedExpected:round(projected),withPrismSplintersUpperModel:round(splitTotal),projectedWithSplintersUpperModel:round(splitProjected)});
}
const costs=C.CAMPAIGN_TECH_TREE.map(node=>({id:node.id,costs:node.costs,total:node.costs.reduce((a,b)=>a+b,0),firstCostSaveOnlyLevel:progression.find(x=>x.total>=node.costs[0])?.level??null,projectedFirstCostSaveOnlyLevel:progression.find(x=>x.projected>=node.costs[0])?.level??null}));
// Seeded Bernoulli reward model uses real enemy selection/specs; assumes every drop collected,
// and both prism splinters killed. This is NOT an autonomous player or survival simulation.
function rewardSimulation(project=false){const samples=[];for(let seed=1;seed<=1000;seed++){
 const random=rng(seed);let credits=0,first30=null;for(let level=1;level<=30;level++){
 const s=C.campaignLevelSpec(level),num=project?Math.ceil(s.enemyCount*1.25):s.enemyCount;
 for(let i=0;i<num;i++){const kind=N.selectEnemyKind('campaign',level,random());const deaths=kind==='prism'?3:1;for(let k=0;k<deaths;k++){random();if(random()<s.currencyDropChance)credits+=s.currencyValue+(random()<C.CAMPAIGN_CURRENCY_BONUS_CHANCE?1:0);}}
 if(credits>=30&&first30===null)first30=level;}
 samples.push({credits,first30});}
 const sorted=samples.map(x=>x.credits).sort((a,b)=>a-b),unlocks=samples.map(x=>x.first30??31).sort((a,b)=>a-b);
 return {runs:samples.length,level:30,meanCredits:round(sorted.reduce((a,b)=>a+b,0)/samples.length),p10Credits:sorted[99],medianCredits:sorted[499],p90Credits:sorted[899],first30CreditLevelP10:unlocks[99],first30CreditLevelMedian:unlocks[499],first30CreditLevelP90:unlocks[899]};}
const testConfig={family:'rocket',rank:6,count:5,scene:'cluster-close',duration:1600};
const a=measure(testConfig,api,true),b=measure(testConfig,api,true),plain=measure(testConfig,normal,true);
const determinism={pass:JSON.stringify(a)===JSON.stringify(b),uninstrumentedFinalStateEqual:JSON.stringify(a.finalState)===JSON.stringify(plain.finalState)};
assert.ok(determinism.pass&&determinism.uninstrumentedFinalStateEqual,'observer or determinism failure');
for(const n of names)assert.equal(hash(fs.readFileSync(path.join(srcdir,n+'.ts'),'utf8')),sourceHashes[n],'production changed during audit');
const results={schemaVersion:1,repo:root,sourceHashes,compilerVersion:ts.version,durationMs,families:F,constants:{MAX_SHOTS:E.MAX_SHOTS,SHOT_SPEED:E.SHOT_SPEED,ARC_BOUNCE_RADIUS:E.ARC_BOUNCE_RADIUS},methodology:{stepMs:8,seed:1729,closeDistance:60,midDistance:240,targetTank:N.enemySpec('juggernaut'),mob:N.enemySpec('glint'),notes:['Real TypeScript compiler transpiles engine/campaign/campaignVolley/enemies in memory; observation wrappers only.','Fixed aim +X, stationary player, enemy speed set to zero. Natural HP and collision radii. Dead targets replenished following step with fresh IDs. No enemy or player invulnerability.','Isolated non-Pulse rows remove mandatory Pulse solely to attribute family damage. Pulse+family rows retain stock rank0/count0 Pulse, unless family is Pulse.','No natural waves in firing fixtures. Prevent wave transitions between steps. All wave enemies and loot excluded from fixture timing.','Shot calls/admissions count only volleys reaching addShot, excluding budget-skipped volleys. They are NOT delivered damage. Damage clipped to actual target HP; rawDamage also records overkill. firstKillMs is first target death, not full-scene clear time.','Cap control changes ONLY MAX_SHOTS in a scratch diagnostic module, not production. Not a proposed production cap increase.','Projection applies ceil(current enemyCount*1.25); reruns on a candidate already containing wave growth must not interpret this as the original projection.','Currency model assumes all enemies/splinters killed and all credits collected; ignores survival, loot expiration, 12-drop cap, 28-enemy split suppression, and purchase spending. Not an actual campaign bot.']},contract,measurements,marginals,capControls,spinParity,rapidOverlap,economy:{milestones,costs,totalTechCost:C.totalCampaignTechCost(),seededCurrent:rewardSimulation(),seededProjected:rewardSimulation(true)},determinism};
const markdown=['# Polygon weapon-balance audit','',`Source: ${root}`,`Compiler: TypeScript ${ts.version}; ${measurements.length} main fixtures; ${marginals.length} marginal fixtures; each ${durationMs/1000}s at 8ms.`, ...results.methodology.notes.map(x=>'- '+x),'','## Contract',`${contract.filter(x=>x.pass).length}/${contract.length} speed/count contracts pass. Repeat deterministic: ${determinism.pass}; instrumented/uninstrumented Campaign final state equal: ${determinism.uninstrumentedFinalStateEqual}.`,'','## Isolated delivered DPS (rank 0/6/10; count 0 or 5)','|Family|Speed|Count|Tank close|Tank mid|Cluster close|Cluster mid|Spread close|Spread mid|','|---|---:|---:|---:|---:|---:|---:|---:|---:|'];
for(const family of F)for(const rank of [0,6,10])for(const count of [0,5])markdown.push('|'+[family,rank,count,...scenes.map(scene=>measurements.find(x=>x.family===family&&x.rank===rank&&x.count===count&&x.scene===scene&&x.loadout==='isolated').dps)].join('|')+'|');
markdown.push('','## Full-arsenal cap diagnostic, all ranks10/count5','|Scene|Capped DPS|Uncapped diagnostic DPS|Evictions|Peak live shots|','|---|---:|---:|---:|---:|');
for(const row of capControls)markdown.push('|'+[row.scene,row.capped.dps,row.uncappedDiagnostic.dps,Object.values(row.capped.byWeapon).reduce((s,x)=>s+x.evictions,0),row.capped.maxLiveShots].join('|')+'|');
markdown.push('','## Early progression (save-only, all drops collected model)','|Level|Wave enemies|Projected wave|Expected credits cumulative|Projected credits|Prism-aware upper model|','|---|---:|---:|---:|---:|---:|');
for(const x of milestones)markdown.push('|'+[x.level,x.enemyCount,x.projectedEnemyCount,x.baseExpected,x.projectedExpected,x.withPrismSplintersUpperModel].join('|')+'|');
markdown.push('','Seeded first 30 levels: `'+JSON.stringify(results.economy.seededCurrent)+'`','Projected: `'+JSON.stringify(results.economy.seededProjected)+'`','',`Total tech cost: ${results.economy.totalTechCost}. Full per-rank costs, first-affordable levels, observed attempts/admissions/effects/eviction radii, marginal curves and spin parity are in JSON.`, '', '## Classification','- Contract failures, if any, are confirmed contract defects; rates matching the requested contract are not tuning defects.','- Cap-induced damage regression versus diagnostic control is a confirmed mechanical interaction; desired cap/fairness policy remains a design decision.','- Volley geometry excludes engine muzzle offsets and rendered appearance; inspect emitted positions and body styles to assess Rapid visibility.','- Spin Laser Arcade/Campaign damage difference is measured below; whether intentional needs design confirmation.','- Count increases can widen/re-angle a volley and lower hits at some distances; isolated deterministic target geometry is not enough to declare a global balance defect.','', '## Spin Laser at Campaign speed6/count0 versus isolated Arcade pickup','|Scene|Arcade DPS|Campaign DPS|Arcade raw damage|Campaign raw damage|','|---|---:|---:|---:|---:|');
for(const x of spinParity)markdown.push('|'+[x.scene,x.arcade.dps,x.campaign.dps,x.arcade.rawDamage,x.campaign.rawDamage].join('|')+'|');
fs.mkdirSync(path.dirname(out),{recursive:true});fs.writeFileSync(out+'.json',JSON.stringify(results,null,2)+'\n');fs.writeFileSync(out+'.md',markdown.join('\n')+'\n');
console.log(JSON.stringify({json:out+'.json',markdown:out+'.md',fixtures:measurements.length,marginals:marginals.length,contractPass:contract.every(x=>x.pass),determinism,cap:capControls.map(x=>({scene:x.scene,capped:x.capped.dps,uncapped:x.uncappedDiagnostic.dps})),economy:results.economy.seededCurrent}));
