import { applyCaptureAction, availableCaptureActions, captureCommanderCount, captureCommanderPlacementRemaining, copyCaptureState, createCaptureGame, currentCaptureActor, resignCapturePlayer, validateCaptureState } from './engine';
import { captureGlobeGameModule } from './module';
import { chooseCaptureAiAction } from './ai';
import { estimateCaptureCombat } from './ai-combat';
import { getCaptureMap } from './maps';
import type { CaptureAction, CaptureState } from './types';
const context={commandId:'commanders',nowMs:0,random:{integer:()=>0}};
const create=(seats=['a','b','c'],firstSeatIndex=0)=>createCaptureGame({mapId:'earth-classic-v1',seed:71,firstSeatIndex,customRules:{commanders:true}},seats,context);
function act(state:CaptureState,action:CaptureAction,actor=currentCaptureActor(state)!):CaptureState{
 const result=applyCaptureAction(state,actor,action,context);if(!result.accepted)throw new Error(result.rejection.code);
 expect(validateCaptureState(result.state)).toMatchObject({valid:true});return result.state;
}
function placed(state=create()):CaptureState{
 while(state.phase==='commander-setup'){
  const actor=currentCaptureActor(state)!;const id=Object.keys(state.territories).find(id=>state.territories[id]!.owner===actor&&!state.territories[id]!.commander)!;
  state=act(state,{type:'place-commander',territoryId:id});
 }return state;
}
function combat(attackCommander=false,defenseCommander=false):{state:CaptureState;from:string;to:string}{
 const initial=placed(),map=getCaptureMap(initial.mapId),from=map.territories[0]!.id,to=map.territories[0]!.adjacent[0]!;
 const territories=Object.fromEntries(Object.entries(initial.territories).map(([id,t])=>{const {commander:_,...plain}=t;return[id,plain];}));
 territories[from]={owner:'a',troops:8,...(attackCommander?{commander:true}:{})};territories[to]={owner:'b',troops:2,...(defenseCommander?{commander:true}:{})};
 return{state:{...initial,territories,phase:'attack',reinforcements:0},from,to};
}
function rolled(state:CaptureState,from:string,to:string,rolls:number[],dice=3){
 let index=0;return applyCaptureAction(state,'a',{type:'attack',from,to,dice},{...context,random:{cryptographic:true,integer:()=>rolls[index++]!}});
}

test('commanders are opt-in and explicitly disabled setup is identical to ordinary setup',()=>{
 const off=createCaptureGame({mapId:'earth-classic-v1',seed:71},['a','b','c'],context);
 expect(createCaptureGame({mapId:'earth-classic-v1',seed:71,customRules:{commanders:false}},['a','b','c'],context)).toEqual(off);
 expect(off.customRules).toBeUndefined();expect(validateCaptureState(off)).toMatchObject({valid:true});
 expect(captureGlobeGameModule.projectState(off,{kind:'spectator'})).not.toHaveProperty('customRules');
});
test.each([{},null,{commanders:1},{commanders:true,extra:true},[],true])('invalid custom rules are rejected at creation and deserialization: %p',value=>{
 expect(()=>createCaptureGame({customRules:value} as any,['a','b'],context)).toThrow();
 expect(validateCaptureState({...create(),customRules:value}).valid).toBe(false);
});
test('each player places two distinct owned commanders before opening turn, preserving first seat',()=>{
 let state=create(['a','b','c'],1);expect(validateCaptureState(state)).toMatchObject({valid:true});
 expect(state.phase).toBe('commander-setup');expect(currentCaptureActor(state)).toBe('b');
 for(const actor of ['b','c','a']){
  for(const remaining of [2,1]){
   expect(currentCaptureActor(state)).toBe(actor);expect(captureCommanderPlacementRemaining(state)).toBe(remaining);
   const hint=availableCaptureActions(state,actor)[0]!;expect(hint.type).toBe('place-commander');
   if(hint.type!=='place-commander')throw new Error('hint');
   const id=hint.territoryIds[0]!;state=act(state,{type:'place-commander',territoryId:id});
  }
  expect(captureCommanderCount(state,actor)).toBe(2);
 }
 expect(state.phase).toBe('trade');expect(currentCaptureActor(state)).toBe('b');expect(state.turnNumber).toBe(1);expect(state.commanderSetup).toBeUndefined();
});
test('placements reject wrong owner, duplicate territory, out-of-turn actors and normal play',()=>{
 let state=create();const own=Object.keys(state.territories).find(id=>state.territories[id]!.owner==='a')!;
 const enemy=Object.keys(state.territories).find(id=>state.territories[id]!.owner==='b')!;
 expect(applyCaptureAction(state,'a',{type:'place-commander',territoryId:enemy},context).accepted).toBe(false);
 expect(applyCaptureAction(state,'b',{type:'place-commander',territoryId:enemy},context).accepted).toBe(false);
 expect(applyCaptureAction(state,'a',{type:'begin-deploy'},context).accepted).toBe(false);
 state=act(state,{type:'place-commander',territoryId:own});
 expect(applyCaptureAction(state,'a',{type:'place-commander',territoryId:own},context).accepted).toBe(false);
 state=placed(state);expect(applyCaptureAction(state,'a',{type:'place-commander',territoryId:enemy},context).accepted).toBe(false);
});
test('all viewers see the immutable rule, commanders and remaining placement count, not setup internals',()=>{
 const state=create();const projection=captureGlobeGameModule.projectState(state,{kind:'spectator'});
 expect(projection.customRules).toEqual({commanders:true});expect(projection.commanderPlacementRemaining).toBe(2);expect(projection).not.toHaveProperty('commanderSetup');
 expect(captureGlobeGameModule.manifest.clientCapabilities).toContain('capture-commanders-v1');
});
test('setup and replacement round trip through versioned saves and defensive clones',()=>{
 let state=create();const id=Object.keys(state.territories).find(id=>state.territories[id]!.owner==='a')!;state=act(state,{type:'place-commander',territoryId:id});
 const saved=captureGlobeGameModule.serializeState(state),restored=captureGlobeGameModule.deserializeState(saved);expect(restored).toMatchObject({valid:true});
 const clone=copyCaptureState(state);expect(clone).toEqual(state);expect(clone.commanderSetup).not.toBe(state.commanderSetup);expect(clone.customRules).not.toBe(state.customRules);
 if(restored.valid){expect(restored.state).toEqual(state);expect(restored.state.commanderSetup).not.toBe((saved.data as any).commanderSetup);}
});
test.each([[true,false],[false,true],[true,true]])('only the highest die gains one and six becomes seven (%s, %s)',(a,d)=>{
 const {state,from,to}=combat(a,d),result=rolled(state,from,to,[5,4,2,5,3]);expect(result.accepted).toBe(true);
 if(!result.accepted)return;const event=result.events[0];expect(event).toMatchObject({type:'battle.rolled',attackerDice:[a?7:6,5,3],defenderDice:[d?7:6,4],attackerCommander:a,defenderCommander:d});
 if(a&&d)expect(event).toMatchObject({attackerLosses:1,defenderLosses:1});
 expect(validateCaptureState(result.state).valid).toBe(true);
});
test('commanders only help the territory they occupy',()=>{
 const {state,from,to}=combat();const other=Object.keys(state.territories).find(id=>id!==from&&id!==to&&state.territories[id]!.owner==='a')!;
 const marked={...state,territories:{...state.territories,[other]:{...state.territories[other]!,commander:true}}};
 const result=rolled(marked,from,to,[5,4,2,5,3]);if(!result.accepted)throw new Error('battle');expect(result.events[0]).toMatchObject({attackerDice:[6,5,3],defenderDice:[6,4],attackerLosses:1,defenderLosses:1});
});
test('conquest destroys the enemy commander and requires the attacking commander to occupy with troops',()=>{
 const {state,from,to}=combat(true,true),result=rolled(state,from,to,[5,5,5,0,0]);if(!result.accepted)throw new Error('battle');
 expect(result.state.phase).toBe('occupy');expect(result.state.territories[to]!.commander).toBeUndefined();expect(result.state.territories[from]!.commander).toBe(true);
 expect(applyCaptureAction(result.state,'a',{type:'end-attack'},context).accepted).toBe(false);
 const next=act(result.state,{type:'occupy',troops:3});expect(next.territories[from]!.commander).toBeUndefined();expect(next.territories[to]!.commander).toBe(true);expect(next.territories[to]!.owner).toBe('a');
 expect(captureCommanderCount(next,'b')).toBe(0);expect(captureCommanderCount(next,'a')).toBe(1);
});
test('conquering without commander never captures the defeated commander',()=>{
 const {state,from,to}=combat(false,true),result=rolled(state,from,to,[5,5,5,0,0]);if(!result.accepted)throw new Error('battle');
 const next=act(result.state,{type:'occupy',troops:3});expect(next.territories[to]!.commander).toBeUndefined();
});
test.each([false,true])('fortification optionally moves the commander with normal troops: %s',moveCommander=>{
 const {state,from,to}=combat(true,false),friendly={...state,phase:'fortify' as const,territories:{...state.territories,[to]:{owner:'a',troops:2}}};
 const next=act(friendly,{type:'fortify',from,to,troops:3,...(moveCommander?{moveCommander:true}:{})});
 expect(next.territories[from]!.troops).toBe(5);expect(next.territories[to]!.troops).toBe(5);
 expect(next.territories[from]!.commander===true).toBe(!moveCommander);expect(next.territories[to]!.commander===true).toBe(moveCommander);
});
test('fortification rejects commander stacking, commander-only movement, malformed flags and absent commander',()=>{
 const {state,from,to}=combat(true,false),friendly={...state,phase:'fortify' as const,territories:{...state.territories,[to]:{owner:'a',troops:2,commander:true}}};
 expect(applyCaptureAction(friendly,'a',{type:'fortify',from,to,troops:3,moveCommander:true},context).accepted).toBe(false);
 expect(applyCaptureAction(friendly,'a',{type:'fortify',from,to,troops:0,moveCommander:true},context).accepted).toBe(false);
 expect(applyCaptureAction(friendly,'a',{type:'fortify',from,to,troops:1,moveCommander:'yes'} as any,context).accepted).toBe(false);
 const absent={...friendly,territories:{...friendly.territories,[from]:{owner:'a',troops:8},[to]:{owner:'a',troops:2}}};
 expect(applyCaptureAction(absent,'a',{type:'fortify',from,to,troops:1,moveCommander:true},context).accepted).toBe(false);
 expect(applyCaptureAction(friendly,'a',{type:'fortify',from,to,troops:1,moveCommander:false},context).accepted).toBe(true);
});
test('losing all commanders grants exactly one replacement on next own turn before normal actions',()=>{
 let state=placed();const territories=Object.fromEntries(Object.entries(state.territories).map(([id,t])=>{if(t.owner!=='b')return[id,t];const {commander:_,...plain}=t;return[id,plain];}));
 state={...state,territories,phase:'fortify',reinforcements:0};expect(currentCaptureActor(state)).toBe('a');
 state=act(state,{type:'end-turn'});expect(currentCaptureActor(state)).toBe('b');expect(state.phase).toBe('commander-replace');expect(captureCommanderPlacementRemaining(state)).toBe(1);
 expect(applyCaptureAction(state,'b',{type:'begin-deploy'},context).accepted).toBe(false);
 const hint=availableCaptureActions(state,'b')[0]!;if(hint.type!=='place-commander')throw new Error('hint');
 expect(hint.territoryIds).toEqual(Object.keys(state.territories).filter(id=>state.territories[id]!.owner==='b'));
 state=act(state,{type:'place-commander',territoryId:hint.territoryIds[0]!});expect(state.phase).toBe('trade');expect(captureCommanderCount(state,'b')).toBe(1);
 expect(applyCaptureAction(state,'b',{type:'place-commander',territoryId:hint.territoryIds[1]!},context).accepted).toBe(false);
});
test('one surviving commander does not produce another replacement',()=>{
 let state=placed();const marker=Object.keys(state.territories).find(id=>state.territories[id]!.owner==='b'&&state.territories[id]!.commander)!;
 const {commander:_,...plain}=state.territories[marker]!;state={...state,phase:'fortify',reinforcements:0,territories:{...state.territories,[marker]:plain}};
 state=act(state,{type:'end-turn'});expect(currentCaptureActor(state)).toBe('b');expect(state.phase).toBe('trade');expect(captureCommanderCount(state,'b')).toBe(1);
});
test('resignation removes commanders and preserves setup queue or immediately wins',()=>{
 let state=create();let result=resignCapturePlayer(state,'a',context);if(!result.accepted)throw new Error('resign');state=result.state;
 expect(validateCaptureState(state).valid).toBe(true);expect(currentCaptureActor(state)).toBe('b');expect(state.phase).toBe('commander-setup');state=placed(state);expect(currentCaptureActor(state)).toBe('b');
 result=resignCapturePlayer(create(['a','b']),'a',context);if(!result.accepted)throw new Error('resign');expect(result.state.phase).toBe('completed');expect(result.state.commanderSetup).toBeUndefined();expect(validateCaptureState(result.state).valid).toBe(true);
});
test.each([1,2,3,4,5] as const)('AI level %i chooses legal distinct commanders and continues through setup',level=>{
 let state=create();for(let i=0;i<6;i+=1){const actor=currentCaptureActor(state)!,decision=chooseCaptureAiAction(state,actor,level);expect(decision?.action.type).toBe('place-commander');state=act(state,decision!.action);}
 expect(state.phase).toBe('trade');for(const actor of ['a','b','c'])expect(captureCommanderCount(state,actor)).toBe(2);
});
test('AI combat odds include both commander bonuses and preserve ordinary odds',()=>{
 expect(estimateCaptureCombat(1,1).win).toBeCloseTo(15/36);
 expect(estimateCaptureCombat(1,1,true,false).win).toBeCloseTo(21/36);
 expect(estimateCaptureCombat(1,1,false,true).win).toBeCloseTo(10/36);
 expect(estimateCaptureCombat(1,1,true,true).win).toBeCloseTo(15/36);
 expect(estimateCaptureCombat(6,4,true,false).win).toBeGreaterThan(estimateCaptureCombat(6,4).win);
 expect(estimateCaptureCombat(6,4,false,true).win).toBeLessThan(estimateCaptureCombat(6,4).win);
});
test('validation rejects invalid markers, excess commanders, incomplete setup and non-enabled placement phases',()=>{
 const initial=create(),ids=Object.keys(initial.territories).filter(id=>initial.territories[id]!.owner==='a');
 for(const bad of [
 {...initial,customRules:{commanders:false}}, {...initial,commanderSetup:null}, {...initial,commanderSetup:{firstTurnIndex:0,remainingActors:['b','a','c']}},
 {...initial,territories:{...initial.territories,[ids[0]!]:{...initial.territories[ids[0]!]!,commander:1}}},
 {...initial,territories:{...initial.territories,...Object.fromEntries(ids.slice(0,3).map(id=>[id,{...initial.territories[id]!,commander:true}]))}},
 {...placed(),phase:'commander-replace'},
 ])expect(validateCaptureState(bad).valid).toBe(false);
});

test.each(['current','future','already-placed'] as const)('setup remains recoverable when a %s player resigns',kind=>{
 let state=create(['a','b','c','d'],2);
 if(kind==='already-placed'){
  for(let n=0;n<2;n+=1){const hint=availableCaptureActions(state,'c')[0]!;if(hint.type!=='place-commander')throw new Error('hint');state=act(state,{type:'place-commander',territoryId:hint.territoryIds[0]!});}
 }
 const actor=kind==='future'?'b':'c',result=resignCapturePlayer(state,actor,context);if(!result.accepted)throw new Error('resign');
 expect(validateCaptureState(result.state).valid).toBe(true);state=placed(result.state);expect(state.phase).toBe('trade');expect(currentCaptureActor(state)).toBe(actor==='c'?'d':'c');
 expect(captureCommanderCount(state,actor)).toBe(0);expect(state.players.find(p=>p.actorId===actor)!.eliminated).toBe(true);
});
test('commander destruction pending occupation survives save/reload and winning occupation transfers attacker',()=>{
 const {state,from,to}=combat(true,true);
 const territories=Object.fromEntries(Object.entries(state.territories).map(([id,t])=>[id,id===to?t:{...t,owner:'a'}]));
 const players=state.players.map(p=>p.actorId==='c'?{...p,eliminated:true}:p);
 const duel={...state,players,territories};const result=rolled(duel,from,to,[5,5,5,0,0]);if(!result.accepted)throw new Error('battle');
 expect(validateCaptureState(result.state).valid).toBe(true);const restored=captureGlobeGameModule.deserializeState(captureGlobeGameModule.serializeState(result.state));if(!restored.valid)throw new Error('reload');
 expect(restored.state.territories[to]!.commander).toBeUndefined();const next=act(restored.state,{type:'occupy',troops:3});expect(next.phase).toBe('completed');expect(next.winner).toBe('a');expect(next.territories[to]!.commander).toBe(true);
});
test('replacement and rules survive save reload; false markers normalize away and normal phase omits placement count',()=>{
 let state=placed();const territories=Object.fromEntries(Object.entries(state.territories).map(([id,t])=>[id,t.owner==='b'?{owner:t.owner,troops:t.troops}:t]));
 state=act({...state,territories,phase:'fortify',reinforcements:0},{type:'end-turn'});
 const restored=captureGlobeGameModule.deserializeState(captureGlobeGameModule.serializeState(state));expect(restored).toMatchObject({valid:true});
 if(restored.valid)expect(restored.state).toEqual(state);
 const normal=placed(),plainId=Object.keys(normal.territories).find(id=>!normal.territories[id]!.commander)!;
 const normalized=validateCaptureState({...normal,territories:{...normal.territories,[plainId]:{...normal.territories[plainId]!,commander:false}}});
 expect(normalized.valid).toBe(true);if(normalized.valid)expect(normalized.state.territories[plainId]).not.toHaveProperty('commander');
 expect(captureGlobeGameModule.projectState(normal,{kind:'spectator'})).not.toHaveProperty('commanderPlacementRemaining');
});
test('AI games exercise commander setup, combat, regeneration and saves without illegal actions',()=>{
 for(const seed of [7,33]){
  let state=createCaptureGame({mapId:'earth-classic-v1',seed,customRules:{commanders:true}},['a','b','c'],context);
  for(let i=0;i<500&&state.phase!=='completed';i+=1){
   const actor=currentCaptureActor(state)!,decision=chooseCaptureAiAction(state,actor,3);expect(decision).not.toBeNull();if(!decision)throw new Error('AI stopped');
   const result=applyCaptureAction(state,actor,decision.action,context);expect(result.accepted).toBe(true);if(!result.accepted)throw new Error(result.rejection.code);state=result.state;
   expect(validateCaptureState(state).valid).toBe(true);
   if(i%50===0){const restored=captureGlobeGameModule.deserializeState(captureGlobeGameModule.serializeState(state));if(!restored.valid)throw new Error('reload');state=restored.state;}
  }
  expect(state.turnNumber).toBeGreaterThan(1);
 }
});
