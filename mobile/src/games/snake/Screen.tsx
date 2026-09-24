import React, { useEffect, useRef, useState } from 'react';
import { AppState, Pressable, StyleSheet, View } from 'react-native';
import { Button, Copy, DirectionPad, Food, GameStage, Stats, colors, useSwipe, swipeSurface } from '../../components/ui';
import type { Direction } from './engine';
import { createSession, tickSession, turnSession, snakeScoreKey, getTickMs, type SnakeDifficulty, type SnakeMode, type SnakePower } from './modes';
import { GameModes, ModeButton } from '../../components/GameModes';
import type { GameProps } from '../types';
import { readSavedGame } from '../session';
import { useGameSession } from '../useGameSession';
import { snakeSessionCodec, type SnakeSnapshot } from './session';

const paces: ReadonlyArray<{id:SnakeDifficulty;name:string;ms:SnakeSnapshot['pace']}> = [{ id:'easy',name:'Easy',ms:260 }, { id:'normal',name:'Normal',ms:180 }, { id:'quick',name:'Quick',ms:120 }];
const difficultyFromPace=(pace:SnakeSnapshot['pace']|undefined):SnakeDifficulty=>paces.find(candidate=>candidate.ms===pace)?.id??'easy';
export function SnakeEyes({ size }: { size: number }) {
  return <View style={{ flexDirection: 'row', gap: size * 0.14 }}>
    {[0,1].map(i => <View key={i} style={{ width: size * 0.23, height: size * 0.28, backgroundColor: '#fff', borderRadius: size, alignItems: 'center', justifyContent: 'center' }}><View style={{ width: size * 0.1, height: size * 0.14, borderRadius: size, backgroundColor: colors.ink }}/></View>)}
  </View>;
}
export function PreviewSnake() {
  return <View accessible={false} importantForAccessibility="no-hide-descendants" style={{ width: 215, height: 154 }}>
    {[[14,94],[56,94],[98,94],[98,52],[140,52]].map(([x,y], i) => <View key={i} style={{ position: 'absolute', left: x, top: y, width: 45, height: 45, borderRadius: i === 4 ? 17 : 12, backgroundColor: i === 4 ? colors.teal : '#83b69d', alignItems: 'center', justifyContent: 'center' }}>{i === 4 && <SnakeEyes size={42}/>}</View>)}
    <View style={{ position: 'absolute', right: 8, top: 0 }}><Food size={42}/></View>
  </View>;
}
const modes=[
 {id:'classic',label:'Classic',detail:'The original 18×18 board. Apples grow your snake; walls and your own body end the run.'},
 {id:'power',label:'Power Run',detail:'Collect rotating power-ups while growing your snake.'},
 {id:'survival',label:'Survival',detail:'Power-ups and temporary obstacles. Outlined ! tiles warn before becoming solid × blocks.'},
 {id:'rival',label:'Rival',detail:'Race the purple AI snake to 10 points. It moves every second turn. Avoid both snakes; if the rival crashes, you win.'},
] as const;
const powers={
 slow:{symbol:'S',name:'Slow',color:'#c9bfe0',detail:'Slows movement for 20 turns.'},
 shield:{symbol:'◇',name:'Shield',color:'#ead59d',detail:'Blocks one crash. Turn away before your next move.'},
 double:{symbol:'×2',name:'Double score',color:'#ecc19d',detail:'Apples score double for 20 turns.'},
 trim:{symbol:'−',name:'Trim',color:'#aed4c0',detail:'Shortens your tail, keeping at least 3 segments.'},
} as const;
export default function SnakeScreen({store,data,registerSession}:GameProps) {
 const [saved]=useState(()=>readSavedGame(data.sessions,snakeSessionCodec));
 const [state,setState]=useState(()=>saved?.state??createSession());
 const current=useRef(state),runningRef=useRef(false),alive=useRef(true),generation=useRef(0);
 const foreground=useRef(!AppState.currentState || AppState.currentState==='active');
 const [running,setRunning]=useState(false),[started,setStarted]=useState(saved?.started??false),[pace,setPace]=useState<SnakeDifficulty>(()=>difficultyFromPace(saved?.pace));
 const startedRef=useRef(started),paceRef=useRef(pace);
 const [options,setOptions]=useState(false),[draftPace,setDraftPace]=useState(pace);
 const selectedPace=paces.find(candidate=>candidate.id===pace)!;
 function pause(){runningRef.current=false;generation.current++;setRunning(false);checkpoint();}
 const {checkpoint}=useGameSession({store,codec:snakeSessionCodec,registerSession,
  getSnapshot:()=>({state:current.current,pace:paces.find(candidate=>candidate.id===paceRef.current)!.ms,started:startedRef.current}),suspend:pause});
 useEffect(()=>{
  alive.current=true;
  const subscription=AppState.addEventListener('change',status=>{foreground.current=status==='active';if(!foreground.current)pause();});
  return ()=>{alive.current=false;runningRef.current=false;generation.current++;subscription.remove();};
 },[]);
 const delay=getTickMs(state,selectedPace.ms);
 useEffect(()=>{
  if(!running)return;
  const owner=++generation.current;
  const timer=setInterval(()=>{
   if(!alive.current || !foreground.current || !runningRef.current || generation.current!==owner)return;
   const previous=current.current,next=tickSession(previous);
   current.current=next;setState(next);
   if(next.score>previous.score)store.recordBest(snakeScoreKey(next.mode,pace),next.score);
   if(next.status!=='playing')pause();
  },delay);
  return ()=>{generation.current++;clearInterval(timer);};
 },[running,delay,store,pace]);
 function onMove(direction:Direction){if(!foreground.current || !alive.current || options)return;const next=turnSession(current.current,direction);current.current=next;setState(next);checkpoint();}
 const ended=state.status!=='playing';
 const swipe=useSwipe(onMove,!ended && !options);
 function start(){
  if(!foreground.current || options)return;
  if(current.current.status!=='playing'){const fresh=createSession(current.current.mode);current.current=fresh;setState(fresh);}
  startedRef.current=true;setStarted(true);runningRef.current=true;setRunning(true);checkpoint();
 }
 function openOptions(){pause();setDraftPace(pace);setOptions(true);}
 function newMode(mode:SnakeMode){pause();const fresh=createSession(mode);current.current=fresh;setState(fresh);paceRef.current=draftPace;setPace(draftPace);startedRef.current=false;setStarted(false);setOptions(false);checkpoint();}
 const mainAction=ended?'Play again':running?'Pause':started?'Resume':'Start';
 const head=state.body[0]!;
 const result=/draw/i.test(state.outcome??'')?'Draw':state.mode==='rival'?(state.status==='won'?'You win':'Rival wins'):state.status==='won'?'Board complete':'Game over';
 const modeLabel=modes.find(m=>m.id===state.mode)!.label;
 return <>
 <GameStage title="Snake" stats={compact=><Stats compact={compact} score={state.score} best={Math.max(state.score,data.best[snakeScoreKey(state.mode,pace)]??0)} unit={state.mode==='classic'?'APPLES':state.mode==='rival'?'YOU / 10':'POINTS'}/>} navigation={<DirectionPad onMove={onMove} disabled={ended || options}/>} board={size=>{
  const cell=Math.max(0,size-6)/state.size;
  return <View testID="snake-board" accessible accessibilityLabel={`Snake board. Head column ${head.x+1}, row ${head.y+1}. Length ${state.body.length}. ${state.food?`Apple column ${state.food.x+1}, row ${state.food.y+1}.`:'Board complete.'} ${modeLabel}. ${state.rival?`Rival head column ${state.rival.body[0]!.x+1}, row ${state.rival.body[0]!.y+1}. Rival score ${state.rival.score}.`:''} ${state.obstacles.map(o=>`${o.activeAt>state.ticks?'Warning':'Obstacle'} column ${o.x+1}, row ${o.y+1}.`).join(' ')}`} style={[local.board,swipeSurface,{width:size,height:size}]} {...swipe}>
   {Array.from({length:state.size*state.size},(_,i)=><View testID="snake-cell" key={i} style={{position:'absolute',left:(i%state.size)*cell,top:Math.floor(i/state.size)*cell,width:cell,height:cell,backgroundColor:(i+Math.floor(i/state.size))%2?'#e8f0e3':'#edf3e8'}}/>)}
   {state.obstacles.map(o=>{const warning=o.activeAt>state.ticks;return <View key={`${o.x},${o.y}`} testID={`snake-${warning?'warning':'obstacle'}-${o.x}-${o.y}`} pointerEvents="none" style={{position:'absolute',left:o.x*cell+1,top:o.y*cell+1,width:Math.max(0,cell-2),height:Math.max(0,cell-2),borderWidth:warning?2:0,borderStyle:warning?'dashed':'solid',borderColor:'#9a651f',borderRadius:cell*.15,backgroundColor:warning?'#f6e0b5':'#52626a',alignItems:'center',justifyContent:'center'}}><Copy selectable={false} allowFontScaling={false} style={{fontSize:Math.max(8,cell*.65),lineHeight:Math.max(9,cell*.8),fontWeight:'900',color:warning?colors.ink:colors.white}}>{warning?'!':'×'}</Copy></View>;})}
   {state.food && <View testID="snake-food" pointerEvents="none" style={{position:'absolute',left:state.food.x*cell,top:state.food.y*cell}}><Food size={cell}/></View>}
   {state.pickup && <View testID="snake-pickup" pointerEvents="none" accessibilityLabel={`${powers[state.pickup.type].name} pickup`} style={{position:'absolute',left:state.pickup.x*cell+1,top:state.pickup.y*cell+1,width:Math.max(0,cell-2),height:Math.max(0,cell-2),borderRadius:cell*.25,backgroundColor:powers[state.pickup.type].color,alignItems:'center',justifyContent:'center',borderWidth:1,borderColor:colors.ink}}><Copy selectable={false} allowFontScaling={false} style={{fontSize:Math.max(8,cell*.5),lineHeight:Math.max(9,cell*.7),fontWeight:'900'}}>{powers[state.pickup.type].symbol}</Copy></View>}
   {state.rival?.body.map((c,i)=><View key={`${c.x},${c.y}`} testID={`snake-rival-${i}`} pointerEvents="none" style={{position:'absolute',left:c.x*cell+1,top:c.y*cell+1,width:Math.max(0,cell-2),height:Math.max(0,cell-2),borderRadius:cell*.28,backgroundColor:i===0?'#654982':'#a391bc',borderWidth:i===0?0:1,borderColor:'#f2eaff',alignItems:'center',justifyContent:'center'}}>{i===0?<SnakeEyes size={Math.max(0,cell-2)}/>:<View style={{width:cell*.18,height:cell*.18,borderRadius:2,backgroundColor:'#f2eaff'}}/>}</View>)}
   {state.body.map((c,i)=><View key={`${c.x},${c.y}`} testID={`snake-body-${i}`} pointerEvents="none" style={{position:'absolute',left:c.x*cell+1,top:c.y*cell+1,width:Math.max(0,cell-2),height:Math.max(0,cell-2),borderRadius:cell*(i===0?.32:.23),backgroundColor:i===0?colors.teal:'#72a88a',justifyContent:'center',alignItems:'center',transform:i===0?[{rotate:({up:'0deg',right:'90deg',down:'180deg',left:'-90deg'} as const)[state.direction]}]:[]}}>{i===0 && <SnakeEyes size={Math.max(0,cell-2)}/>}</View>)}
   {ended && <View pointerEvents="none" style={local.result}><Copy accessibilityRole="header" maxFontSizeMultiplier={1.2} style={{fontWeight:'800'}}>{result}</Copy></View>}
  </View>;
 }}>
  <View testID="snake-actions" style={{flexDirection:'row',gap:8}}><View style={{flex:1}}><Button label={mainAction} onPress={running?pause:start}/></View><View style={{flex:1}}><ModeButton label={`${modeLabel} · ${selectedPace.name}`} testID="snake-mode" onPress={openOptions}/></View></View>
  <View style={{flexDirection:'row',flexWrap:'wrap',gap:6,alignItems:'center',justifyContent:'center'}}>
   {(state.rival || state.effects.slow || state.effects.shield || state.effects.double) ? <View testID="snake-hud" style={{width:130,maxHeight:48,alignItems:'center',justifyContent:'center'}}>
    {state.rival && <Copy testID="rival-score" maxFontSizeMultiplier={1.1} style={{fontSize:12,lineHeight:18,fontWeight:'800'}}>Rival {state.rival.score}/10</Copy>}
    <View style={{flexDirection:'row',gap:3}}>{(['slow','shield','double'] as const).filter(type=>!!state.effects[type]).map(type=><View key={type} testID={`snake-effect-${type}`} accessibilityLabel={`${powers[type].name} ${type==='shield'?'ready':`${state.effects[type]} turns`}`} style={{backgroundColor:powers[type].color,borderRadius:8,paddingHorizontal:5}}><Copy allowFontScaling={false} style={{fontSize:12,lineHeight:22,fontWeight:'800'}}>{powers[type].symbol}{type==='shield'?'':state.effects[type]}</Copy></View>)}</View>
   </View> : null}
  </View>
 </GameStage>
 {options && <GameModes title="Snake modes" modes={modes} value={state.mode} onClose={()=>setOptions(false)} onStart={newMode}>
  <Copy accessibilityRole="header" style={{fontWeight:'800'}}>Pace</Copy><View accessibilityRole="radiogroup" accessibilityLabel="Snake pace" style={local.paces}>
   {paces.map(p=><Pressable key={p.id} accessibilityRole="radio" accessibilityLabel={`${p.name} pace`} aria-checked={draftPace===p.id} accessibilityState={{checked:draftPace===p.id}} onPress={()=>setDraftPace(p.id)} style={[local.pace,{backgroundColor:draftPace===p.id?colors.mint:colors.white}]}><Copy style={{fontSize:14,fontWeight:'700'}}>{draftPace===p.id?'●':'○'} {p.name}</Copy></Pressable>)}
  </View>
  <Copy accessibilityRole="header" style={{fontWeight:'800'}}>Power-ups</Copy>
  {(Object.keys(powers) as SnakePower[]).map(type=><View key={type} style={{flexDirection:'row',gap:10,alignItems:'center'}}><View style={{width:32,height:32,borderRadius:8,backgroundColor:powers[type].color,alignItems:'center',justifyContent:'center'}}><Copy style={{fontWeight:'800'}}>{powers[type].symbol}</Copy></View><View style={{flex:1}}><Copy style={{fontWeight:'800'}}>{powers[type].name}</Copy><Copy>{powers[type].detail}</Copy></View></View>)}
 </GameModes>}
 </>;
}
const local=StyleSheet.create({
 board:{borderRadius:24,overflow:'hidden',borderWidth:3,borderColor:'#ccdbcb'},
 result:{position:'absolute',top:'40%',alignSelf:'center',backgroundColor:colors.white,borderRadius:12,padding:12},
 paces:{flexDirection:'row',gap:6,flexWrap:'wrap'},
 pace:{flex:1,minWidth:78,minHeight:48,borderRadius:12,paddingVertical:12,paddingHorizontal:6,alignItems:'center',justifyContent:'center',borderWidth:1,borderColor:colors.line},
});
