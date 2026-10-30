import { applyCaptureAction, availableCaptureActions, CAPTURE_INITIAL_TROOPS, CAPTURE_NEUTRAL_ACTOR, CAPTURE_UNCLAIMED_ACTOR, captureCommanderCount, copyCaptureState, createCaptureGame, currentCaptureActor, resignCapturePlayer, validateCaptureState } from './engine';
import { chooseCaptureAiAction } from './ai';
import { captureGlobeGameModule } from './module';
import type { CaptureAction, CaptureMapId, CaptureState } from './types';
const context={commandId:'classic',nowMs:0,random:{integer:()=>0}};
const create=(count=3,seed=71,commanders=false,mapId:CaptureMapId='earth-classic-v1')=>createCaptureGame({mapId,seed,customRules:{commanders,classicSetup:true}},Array.from({length:count},(_,i)=>`p${i}`),context);
function act(state:CaptureState,action:CaptureAction,actor=currentCaptureActor(state)!):CaptureState{
 const result=applyCaptureAction(state,actor,action,context);if(!result.accepted)throw new Error(result.rejection.code);expect(validateCaptureState(result.state)).toMatchObject({valid:true});return result.state;
}
function nextPlacement(state:CaptureState):CaptureAction{
 const hint=availableCaptureActions(state,currentCaptureActor(state)!)[0]!;
 if(hint.type!=='claim-territory'&&hint.type!=='reinforce-start'&&hint.type!=='place-commander')throw new Error('unexpected hint');
 return{type:hint.type,territoryId:hint.territoryIds[0]!};
}
function finishInitial(state:CaptureState):CaptureState{while(state.phase==='setup-claim'||state.phase==='setup-reinforce')state=act(state,nextPlacement(state));return state;}

test('classic setup starts with only unclaimed zero-troop territories and all starting armies in reserve',()=>{
 const state=create();expect(state.phase).toBe('setup-claim');expect(validateCaptureState(state).valid).toBe(true);
 expect(Object.values(state.territories).every(t=>t.owner===CAPTURE_UNCLAIMED_ACTOR&&t.troops===0)).toBe(true);
 expect(state.initialSetup!.remainingTroops).toEqual({p0:35,p1:35,p2:35});expect(state.players.every(p=>!p.eliminated)).toBe(true);
 expect(captureGlobeGameModule.isActorActive(state,'p0')).toBe(true);
});
test('classic first player is seeded-random, independently of firstSeatIndex, and authoritative entropy wins',()=>{
 const starters=new Set<number>();for(let seed=1;seed<=20;seed+=1)starters.add(create(3,seed).turnIndex);expect(starters.size).toBe(3);
 const settings={mapId:'earth-classic-v1' as const,seed:71,customRules:{commanders:false,classicSetup:true}};
 const a=createCaptureGame({...settings,firstSeatIndex:0},['p0','p1','p2'],context),b=createCaptureGame({...settings,firstSeatIndex:2},['p0','p1','p2'],context);expect(a).toEqual(b);
 let call=0;const secure=createCaptureGame(settings,['p0','p1','p2'],{random:{cryptographic:true,integer:()=>call++===0?2:0}});expect(secure.turnIndex).toBe(2);
 expect(secure.initialSetup!.firstTurnIndex).toBe(2);expect(create(3,71)).toEqual(create(3,71));
});
test('claiming rotates one player and one troop per action until every territory is owned',()=>{
 let state=create(3);const first=state.turnIndex,count=Object.keys(state.territories).length;
 for(let i=0;i<count;i+=1){expect(state.phase).toBe('setup-claim');expect(state.turnIndex).toBe((first+i)%3);const action=nextPlacement(state);if(action.type!=='claim-territory')throw new Error('claim');
  const actor=currentCaptureActor(state)!,before=state.initialSetup!.remainingTroops[actor]!;state=act(state,action);expect(state.territories[action.territoryId]).toEqual({owner:actor,troops:1});expect(state.initialSetup!.remainingTroops[actor]).toBe(before-1);
 }
 expect(state.phase).toBe('setup-reinforce');expect(state.turnIndex).toBe((first+count)%3);expect(Object.values(state.territories).some(t=>t.owner===CAPTURE_UNCLAIMED_ACTOR)).toBe(false);
});
test.each([2,3,4,5,6,7,8])('classic setup uses the original exact per-player total for %i players, including claimed troops',count=>{
 let state=create(count,17,false,'shattered-reaches-v2'),first=state.turnIndex,actions=0;
 while(state.phase==='setup-claim'||state.phase==='setup-reinforce'){state=act(state,nextPlacement(state));actions+=1;expect(actions).toBeLessThanOrEqual(count*CAPTURE_INITIAL_TROOPS[count]!);}
 expect(actions).toBe(count*CAPTURE_INITIAL_TROOPS[count]!);expect(state.phase).toBe('trade');expect(state.turnIndex).toBe(first);expect(state.turnNumber).toBe(1);expect(state.initialSetup).toBeUndefined();
 for(const player of state.players)expect(Object.values(state.territories).filter(t=>t.owner===player.actorId).reduce((sum,t)=>sum+t.troops,0)).toBe(CAPTURE_INITIAL_TROOPS[count]);
 expect(Object.values(state.territories).some(t=>t.owner===CAPTURE_NEUTRAL_ACTOR||t.owner===CAPTURE_UNCLAIMED_ACTOR)).toBe(false);
});
test('classic setup cannot deploy early, claim twice, place commanders early, use another actor, or submit extra amounts',()=>{
 let state=create(3,71,true),actor=currentCaptureActor(state)!,action=nextPlacement(state);if(action.type!=='claim-territory')throw new Error('claim');
 for(const bad of [{type:'begin-deploy'},{type:'place-commander',territoryId:action.territoryId},{type:'reinforce-start',territoryId:action.territoryId},{...action,troops:2}])expect(applyCaptureAction(state,actor,bad as any,context).accepted).toBe(false);
 const other=state.players.find(p=>p.actorId!==actor)!.actorId;expect(applyCaptureAction(state,other,action,context).accepted).toBe(false);
 state=act(state,action);expect(applyCaptureAction(state,currentCaptureActor(state)!,action,context).accepted).toBe(false);
 while(state.phase==='setup-claim')state=act(state,nextPlacement(state));
 const enemy=Object.keys(state.territories).find(id=>state.territories[id]!.owner!==currentCaptureActor(state))!;
 expect(applyCaptureAction(state,currentCaptureActor(state)!,{type:'reinforce-start',territoryId:enemy},context).accepted).toBe(false);
});
test('classic + commanders completes all troop placement before each player chooses commanders',()=>{
 let state=create(3,23,true),first=state.turnIndex;state=finishInitial(state);expect(state.phase).toBe('commander-setup');expect(state.turnIndex).toBe(first);expect(state.initialSetup).toBeUndefined();
 expect(Object.values(state.territories).some(t=>t.commander)).toBe(false);
 for(let i=0;i<6;i+=1)state=act(state,nextPlacement(state));expect(state.phase).toBe('trade');expect(state.turnIndex).toBe(first);
 for(const player of state.players)expect(captureCommanderCount(state,player.actorId)).toBe(2);
});
test('save/reload and projection preserve starting player, reserve counts, rules and current stage',()=>{
 let state=create(4,32,true);const first=state.turnIndex;
 for(let i=0;i<49;i+=1){state=act(state,nextPlacement(state));if(i===0||i===40||i===48){
  const saved=captureGlobeGameModule.serializeState(state),restored=captureGlobeGameModule.deserializeState(saved);expect(restored.valid).toBe(true);if(!restored.valid)throw new Error('reload');expect(restored.state).toEqual(state);state=restored.state;
  expect(state.initialSetup!.firstTurnIndex).toBe(first);const projection=captureGlobeGameModule.projectState(state,{kind:'spectator'});expect(projection.customRules).toEqual({commanders:true,classicSetup:true});expect(projection.initialTroopsRemaining).toEqual(state.initialSetup!.remainingTroops);expect(projection).not.toHaveProperty('initialSetup');
 }}
 const cloned=copyCaptureState(state);expect(cloned.initialSetup).not.toBe(state.initialSetup);expect(cloned.initialSetup!.remainingTroops).not.toBe(state.initialSetup!.remainingTroops);
 expect(captureGlobeGameModule.manifest.clientCapabilities).toContain('capture-classic-setup-v1');
});
test('setup resignation is rejected without changing state; leave/resume remains possible',()=>{
 let state=create(8,2);for(const player of state.players){const result=resignCapturePlayer(state,player.actorId,context);expect(result).toMatchObject({accepted:false,rejection:{code:'initial-setup-in-progress'}});}
 while(state.phase==='setup-claim')state=act(state,nextPlacement(state));expect(resignCapturePlayer(state,currentCaptureActor(state)!,context)).toMatchObject({accepted:false,rejection:{code:'initial-setup-in-progress'}});
 expect(captureGlobeGameModule.deserializeState(captureGlobeGameModule.serializeState(state)).valid).toBe(true);
});
test('default/explicit automatic retain exact ordinary RNG, territories and projection shape',()=>{
 const settings={mapId:'earth-classic-v1' as const,seed:91};const ordinary=createCaptureGame(settings,['a','b'],context);
 expect(createCaptureGame({...settings,customRules:{commanders:false,classicSetup:false}},['a','b'],context)).toEqual(ordinary);
 expect(ordinary.territories).toEqual(createCaptureGame(settings,['a','b'],context).territories);expect(ordinary.initialSetup).toBeUndefined();
 const projection=captureGlobeGameModule.projectState(ordinary,{kind:'spectator'});expect(projection).not.toHaveProperty('initialTroopsRemaining');expect(projection).not.toHaveProperty('customRules');
});
test('invalid setup state, neutral ownership, altered totals/turn order and unclaimed outside setup are rejected',()=>{
 const state=create(),id=Object.keys(state.territories)[0]!,actor=currentCaptureActor(state)!;
 for(const bad of [
 {...state,customRules:{commanders:false,classicSetup:'yes'}}, {...state,initialSetup:null}, {...state,phase:'attack'},
 {...state,turnIndex:(state.turnIndex+1)%3}, {...state,initialSetup:{...state.initialSetup,remainingTroops:{...state.initialSetup!.remainingTroops,[actor]:1}}},
 {...state,territories:{...state.territories,[id]:{owner:CAPTURE_NEUTRAL_ACTOR,troops:1}}},
 {...state,territories:{...state.territories,[id]:{owner:CAPTURE_UNCLAIMED_ACTOR,troops:1}}},
 ])expect(validateCaptureState(bad).valid).toBe(false);
});
test.each([1,2,3,4,5] as const)('AI level %i completes both setup rules with legal actions and exact starting armies',level=>{
 let state=create(3,71,true),count=0;const first=state.turnIndex;
 while(state.phase==='setup-claim'||state.phase==='setup-reinforce'||state.phase==='commander-setup'){
  const actor=currentCaptureActor(state)!,choice=chooseCaptureAiAction(state,actor,level);expect(choice).not.toBeNull();if(!choice)throw new Error('AI stalled');state=act(state,choice.action);count+=1;expect(count).toBeLessThan(120);
 }
 expect(count).toBe(111);expect(state.turnIndex).toBe(first);expect(state.phase).toBe('trade');
});
