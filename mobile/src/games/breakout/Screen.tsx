import React, { memo, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Modal, PanResponder, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Button, Copy, GameStage, Stats, colors, styles, swipeSurface } from '../../components/ui';
import type { GameProps } from '../types';
import { GameModes, ModeButton } from '../../components/GameModes';
import { breakoutScoreKey, type BreakoutMode } from './engine';
const modes=[{id:'classic',label:'Classic',detail:'The original brick wall and five catchable powers.'},{id:'arcade',label:'Arcade',detail:'Six layouts, armored bricks (2 hits), explosive chains (✹), and combos up to ×5. Paddle contact resets the combo.'}] as const;
import { advance, BALL_RADIUS, BOARD_SIZE, createBreakout, launch, movePaddle, nextLevel, PADDLE_HEIGHT, PICKUP_RADIUS, POWER_UP_TYPES, setPaused, type Brick, type BreakoutState, type PowerUpType } from './engine';

const powers: Record<PowerUpType, { symbol: string; name: string; color: string; detail: string }> = {
  wide: { symbol: 'W', name: 'Wide paddle', color: '#badbc5', detail: 'Wider paddle for 12 seconds.' },
  multiball: { symbol: '3', name: 'Multiball', color: '#c4d9ef', detail: 'Splits into up to three balls.' },
  slow: { symbol: 'S', name: 'Slow ball', color: '#dbd1ee', detail: 'Slower balls for 10 seconds.' },
  fireball: { symbol: 'F', name: 'Fireball', color: '#f3c5a2', detail: 'Balls pass through bricks for 8 seconds.' },
  shield: { symbol: '◇', name: 'Safety shield', color: '#f0dfa1', detail: 'Saves one ball at the bottom.' },
};
const BrickView = memo(function BrickView({ brick, scale }: { brick: Brick; scale: number }) {
  const power = brick.power ? powers[brick.power] : null;
  const special=brick.kind==='armored' ? {id:'armored-brick',symbol:String(brick.hp??2),color:'#aeb6d4'} : brick.kind==='blast' ? {id:'blast-brick',symbol:'✹',color:'#edbba5'} : null;
  return <View testID={`breakout-brick-${brick.id}`} pointerEvents="none" style={{ position: 'absolute', left: brick.x * scale, top: brick.y * scale, width: brick.width * scale, height: brick.height * scale, flexDirection:'row', borderRadius: 4 * scale, backgroundColor: special?.color ?? power?.color ?? ['#93b8c3', '#b5cfd2', '#d5e2db'][Math.floor(brick.y / 25) % 3] }}>
    {special && <View testID={special.id} accessibilityLabel={brick.kind==='armored' ? `Armored brick: ${brick.hp??2} hits left` : 'Explosive brick'} style={local.center}><Copy selectable={false} allowFontScaling={false} style={{fontWeight:'900',fontSize:Math.max(8,12*scale),lineHeight:brick.height*scale,includeFontPadding:false}}>{special.symbol}</Copy></View>}
    {power && <View testID={`special-brick-${brick.power}`} accessibilityLabel={`${power.name} brick`} style={local.center}><Copy selectable={false} allowFontScaling={false} style={{ fontSize: Math.max(8, 12 * scale), lineHeight: brick.height*scale, includeFontPadding:false, fontWeight: '900' }}>{power.symbol}</Copy></View>}
  </View>;
});
export function PreviewBreakout() {
  return <View accessible={false} importantForAccessibility="no-hide-descendants" style={{ width: 200, height: 154 }}>
    {Array.from({length: 12},(_,i)=><View key={i} style={{position:'absolute',left:(i%4)*48+6,top:Math.floor(i/4)*23+8,width:42,height:17,borderRadius:4,backgroundColor:i<4 ? '#93b8c3' : powers[POWER_UP_TYPES[i%5]!].color}}/>)}
    <View style={{position:'absolute',left:92,top:104,width:12,height:12,borderRadius:6,backgroundColor:colors.ink}}/>
    <View style={{position:'absolute',left:62,top:134,width:76,height:12,borderRadius:6,backgroundColor:colors.teal}}/>
  </View>;
}
function activePowers(state: BreakoutState): Array<{type:PowerUpType; label:string; short:string}> {
  const list: Array<{type:PowerUpType; label:string; short:string}> = [];
  for (const [type,ms] of [['wide',state.effects.wideMs],['slow',state.effects.slowMs],['fireball',state.effects.fireballMs]] as const) {
    if(ms>0) list.push({type,label:`${powers[type].name}: ${Math.ceil(ms/1000)} seconds`,short:`${powers[type].symbol}${Math.ceil(ms/1000)}`});
  }
  if(state.balls.length>1) list.push({type:'multiball',label:`Multiball: ${state.balls.length} balls`,short:`×${state.balls.length}`});
  if(state.effects.shield) list.push({type:'shield',label:'Safety shield ready',short:'◇'});
  return list;
}
export default function BreakoutScreen({ store, data }: GameProps) {
  const [state,setState] = useState(()=>createBreakout());
  const [options,setOptions]=useState(false);
  const current = useRef(state);
  const foreground = useRef(!AppState.currentState || AppState.currentState === 'active');
  const alive = useRef(true);
  const generation = useRef(0);
  const [legend,setLegend] = useState(false);
  const boardWidth = useRef(BOARD_SIZE);
  const dragStart = useRef<number | null>(null);
  function publish(next: BreakoutState) {
    if(!alive.current || next===current.current) return;
    const previousScore=current.current.score;
    current.current=next;setState(next);
    if(next.score>previousScore) store.recordBest(breakoutScoreKey(next.mode),next.score);
  }
  const publishRef=useRef(publish);publishRef.current=publish;
  useEffect(()=>{
    alive.current=true;
    const subscription=AppState.addEventListener('change',status=>{
      foreground.current=status==='active';
      if(!foreground.current) { dragStart.current=null;publishRef.current(setPaused(current.current,true)); }
    });
    return ()=>{alive.current=false;generation.current++;subscription.remove();};
  },[]);
  useEffect(()=>{
    if(state.status!=='playing') return;
    const owner=++generation.current;
    let last:number | null=null;
    let frame:number;
    const tick=(now:number)=>{
      if(!alive.current || generation.current!==owner || !foreground.current || current.current.status!=='playing') return;
      if(last!==null) publishRef.current(advance(current.current,now-last));
      last=now;
      if(current.current.status==='playing') frame=requestAnimationFrame(tick);
    };
    frame=requestAnimationFrame(tick);
    return ()=>{generation.current++;cancelAnimationFrame(frame);};
  },[state.status]);
  const responder=useMemo(()=>PanResponder.create({
    onStartShouldSetPanResponder: ()=>foreground.current && ['ready','playing'].includes(current.current.status),
    onMoveShouldSetPanResponder: ()=>foreground.current && ['ready','playing'].includes(current.current.status),
    onPanResponderGrant: ()=>{dragStart.current=current.current.paddle.x;},
    onPanResponderMove: (_event,gesture)=>{
      if(dragStart.current===null || !foreground.current || boardWidth.current<=0) return;
      publishRef.current(movePaddle(current.current,dragStart.current + gesture.dx * BOARD_SIZE / boardWidth.current));
    },
    onPanResponderRelease: ()=>{dragStart.current=null;},
    onPanResponderTerminate: ()=>{dragStart.current=null;},
    onPanResponderTerminationRequest: ()=>false,
  }),[]).panHandlers;
  function mainAction() {
    if(!foreground.current) return;
    const s=current.current;
    if(s.status==='ready') publish(launch(s));
    else if(s.status==='playing') publish(setPaused(s,true));
    else if(s.status==='paused') publish(setPaused(s,false));
    else if(s.status==='levelCleared') publish(nextLevel(s));
    else publish(createBreakout(s.mode));
  }
  const action={ready:'Launch',playing:'Pause',paused:'Resume',levelCleared:'Next level',lost:'Play again'}[state.status];
  const moving=state.status==='ready'||state.status==='playing';
  const active=activePowers(state);
  const status=state.status==='lost' ? 'Game over' : state.status==='levelCleared' ? 'Level cleared' : state.status==='paused' ? 'Paused' : null;
  const direction=(delta:number,label:string,symbol:string)=><Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{disabled:!moving}} disabled={!moving} onPress={()=>{if(foreground.current) publish(movePaddle(current.current,current.current.paddle.x+delta));}} style={[styles.arrow,!moving && {opacity:0.4}]}><Copy selectable={false} allowFontScaling={false} style={styles.arrowText}>{symbol}</Copy></Pressable>;
  return <>
    <GameStage title="Breakout" stats={<Stats score={state.score} best={Math.max(data.best[breakoutScoreKey(state.mode)] ?? 0,state.score)}/>} board={size=>{
      const scale=size/BOARD_SIZE;
      return <View testID="breakout-board" accessible accessibilityLabel={`Breakout board. Level ${state.level}. Lives ${state.lives}. ${state.bricks.length} bricks. ${state.balls.length} balls. ${state.status}. ${active.map(p=>p.label).join('. ')}`} onLayout={event=>{boardWidth.current=event.nativeEvent.layout.width;dragStart.current=null;}} style={[local.board,swipeSurface,{width:size,height:size}]} {...responder}>
        {state.status==='ready' && state.balls.slice(0,1).flatMap(ball=>Array.from({length:6},(_,i)=>{const t=(i+1)*0.06;return <View key={i} testID={`launch-guide-${i}`} pointerEvents="none" style={{position:'absolute',left:(ball.x+ball.vx*t-1.5)*scale,top:(ball.y+ball.vy*t-1.5)*scale,width:3*scale,height:3*scale,borderRadius:3,backgroundColor:'#698f86'}}/>;}))}
        {state.bricks.map(brick=><BrickView key={brick.id} brick={brick} scale={scale}/>)}
        {state.pickups.map(p=><View key={p.id} testID={`breakout-pickup-${p.id}`} pointerEvents="none" accessibilityLabel={`${powers[p.type].name} pickup`} style={{position:'absolute',left:(p.x-PICKUP_RADIUS)*scale,top:(p.y-PICKUP_RADIUS)*scale,width:2*PICKUP_RADIUS*scale,height:2*PICKUP_RADIUS*scale,borderRadius:4*scale,backgroundColor:powers[p.type].color,alignItems:'center',justifyContent:'center'}}><Copy selectable={false} allowFontScaling={false} style={{fontSize:Math.max(8,10*scale),lineHeight:Math.max(8,12*scale),fontWeight:'900'}}>{powers[p.type].symbol}</Copy></View>)}
        {state.effects.shield && <View testID="breakout-shield" pointerEvents="none" style={{position:'absolute',left:0,bottom:0,width:size,height:3*scale,backgroundColor:'#cba449'}}/>}
        <View testID="breakout-paddle" pointerEvents="none" style={{position:'absolute',left:(state.paddle.x-state.paddle.width/2)*scale,top:state.paddle.y*scale,width:state.paddle.width*scale,height:PADDLE_HEIGHT*scale,borderRadius:5*scale,backgroundColor:colors.teal}}/>
        {state.balls.map(ball=><View key={ball.id} testID={`breakout-ball-${ball.id}`} pointerEvents="none" style={{position:'absolute',left:(ball.x-BALL_RADIUS)*scale,top:(ball.y-BALL_RADIUS)*scale,width:2*BALL_RADIUS*scale,height:2*BALL_RADIUS*scale,borderRadius:BALL_RADIUS*scale,backgroundColor:state.effects.fireballMs>0 ? '#ba521f' : state.effects.slowMs>0 ? '#675094' : colors.ink}}/>)}
        <View pointerEvents="none" style={{position:'absolute',top:6*scale,left:10*scale,right:10*scale,flexDirection:'row',gap:5*scale}}>
          {state.mode==='arcade' && <Copy testID="breakout-combo" selectable={false} allowFontScaling={false} style={{fontSize:Math.max(8,11*scale),lineHeight:Math.max(10,14*scale),fontWeight:'800'}}>×{Math.max(1,state.combo)}</Copy>}
          {active.map(p=><View key={p.type} testID={`active-power-${p.type}`} accessibilityLabel={p.label} style={{backgroundColor:powers[p.type].color,borderRadius:4,paddingHorizontal:4*scale}}><Copy selectable={false} allowFontScaling={false} style={{fontSize:Math.max(8,10*scale),lineHeight:Math.max(10,14*scale),fontWeight:'800'}}>{p.short}</Copy></View>)}
        </View>
        {status && <View pointerEvents="none" style={local.result}><Copy maxFontSizeMultiplier={1.2} style={{fontWeight:'800'}}>{status}</Copy></View>}
      </View>;
    }}>
      {compact=><>
        <View style={local.actionRow}><View style={{flex:1}}><Button label={action} onPress={mainAction}/></View><View style={{flex:1}}><Button label="Power-ups" secondary onPress={()=>{publish(setPaused(current.current,true));dragStart.current=null;setLegend(true);}}/></View></View>
        <View style={[local.infoRow,{flexDirection:compact ? 'row' : 'column'}]}>
          <Copy testID="breakout-status" maxFontSizeMultiplier={1.2} style={{fontSize:14,lineHeight:20,fontWeight:'700',flexShrink:1}}>Level {state.level} · Lives {state.lives}</Copy>
          <View style={{flexDirection:'row',gap:6}}>{direction(-24,'Move left','←')}{direction(24,'Move right','→')}<ModeButton label={modes.find(m=>m.id===state.mode)?.label ?? 'Classic'} testID="breakout-mode" onPress={()=>{publish(setPaused(current.current,true));dragStart.current=null;setOptions(true);}}/></View>
        </View>
      </>}
    </GameStage>
    {options && <GameModes title="Breakout modes" modes={modes} value={state.mode} onClose={()=>setOptions(false)} onStart={(mode:BreakoutMode)=>{generation.current++;publish(createBreakout(mode));setOptions(false);}}/>}
    {legend && <Modal transparent animationType="none" visible onRequestClose={()=>setLegend(false)}>
      <View style={local.scrim}><View testID="power-legend" accessibilityViewIsModal style={local.dialog}>
        <ScrollView contentContainerStyle={{padding:16,gap:12}}>
          <Copy accessibilityRole="header" style={{fontSize:24,fontWeight:'800'}}>Power-ups</Copy>
          <Copy>Catch the falling pickup with your paddle.</Copy>
          {POWER_UP_TYPES.map(type=><View key={type} style={{flexDirection:'row',alignItems:'center',gap:12}}>
            <View style={{width:32,height:32,borderRadius:8,backgroundColor:powers[type].color,alignItems:'center',justifyContent:'center'}}><Copy selectable={false} allowFontScaling={false} style={{fontWeight:'900'}}>{powers[type].symbol}</Copy></View>
            <View style={{flex:1}}><Copy style={{fontWeight:'800'}}>{powers[type].name}</Copy><Copy>{powers[type].detail}</Copy></View>
          </View>)}
          <Button label="Close" onPress={()=>setLegend(false)}/>
        </ScrollView>
      </View></View>
    </Modal>}
  </>;
}
const local=StyleSheet.create({
  board:{backgroundColor:'#e5eeec',borderRadius:18,overflow:'hidden'},
  center:{flex:1,alignItems:'center',justifyContent:'center'},
  actionRow:{flexDirection:'row',gap:8},
  infoRow:{alignItems:'center',justifyContent:'space-between',gap:8},
  result:{position:'absolute',top:'50%',alignSelf:'center',paddingVertical:8,paddingHorizontal:12,borderRadius:10,backgroundColor:colors.white},
  scrim:{flex:1,padding:16,backgroundColor:'rgba(20,35,35,0.35)',alignItems:'center',justifyContent:'center'},
  dialog:{width:'100%',maxWidth:460,maxHeight:'100%',backgroundColor:colors.paper,borderRadius:18,overflow:'hidden'},
});
