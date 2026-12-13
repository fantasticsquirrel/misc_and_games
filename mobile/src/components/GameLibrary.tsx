import React, { useEffect, useMemo, useRef } from 'react';
import { AccessibilityInfo, Platform, Pressable, ScrollView, StyleSheet, View, findNodeHandle, useWindowDimensions } from 'react-native';
import { gameModules } from '../games/registry';
import { isDurable, summarize } from '../games/libraryResume';
import type { GameModule, LibrarySummary } from '../games/types';
import type { GameStore, Snapshot } from '../storage/store';
import { Button, Copy, colors } from './ui';
import { SaveWarning } from './SaveRecovery';

type Props = {
  snapshot: Snapshot;
  store: GameStore;
  returnId: string | null;
  open: (game:GameModule,summary:LibrarySummary)=>void;
};

export function GameLibrary({snapshot,store,returnId,open}:Props) {
  const {width,height,fontScale} = useWindowDimensions();
  const row = height < 460 || width < 600 && fontScale <= 1.25;
  const columns = row || fontScale >= 1.5 ? 1 : width >= 1080 ? 4 : width >= 680 ? 2 : 1;
  const artwork = row ? Math.min(width * 0.26,128) : height < 740 ? 84 : 106;
  const cards = useMemo(()=>gameModules.map(game=>({game,summary:summarize(game,snapshot.data)})),[snapshot.data]);
  const scroll = useRef<ScrollView>(null);
  const target = useRef<React.ElementRef<typeof Pressable>>(null);
  const restored = useRef(false);
  const gridY = useRef(0);
  const frame = useRef<number | null>(null);
  useEffect(()=>()=>{if(frame.current!==null)cancelAnimationFrame(frame.current);},[]);
  function restore(y:number) {
    if (restored.current) return;
    if (frame.current!==null) cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(()=>{
      const button = target.current;
      if (!button) return;
      restored.current = true;
      if (Platform.OS==='web') {
        button.focus();
        (button as unknown as HTMLElement).scrollIntoView?.({block:'nearest'});
      } else {
        scroll.current?.scrollTo({y:gridY.current+y,animated:false});
        const handle = findNodeHandle(button);
        if (handle!==null) AccessibilityInfo.setAccessibilityFocus(handle);
      }
    });
  }
  return <ScrollView ref={scroll} testID="library-scroll" contentContainerStyle={s.scroll}>
    <SaveWarning store={store} snapshot={snapshot}/>
    <View testID="library-grid" onLayout={e=>{gridY.current=e.nativeEvent.layout.y;}} style={[s.grid,columns>1 && s.wide]}>
      {cards.map(({game,summary})=>{
        const resume = summary.status==='valid';
        const needsReview = summary.status==='unsupported'||summary.status==='damaged';
        const returning = returnId===game.id;
        return <View key={game.id} testID={`game-card-${game.id}`}
          onLayout={returning ? e=>restore(e.nativeEvent.layout.y) : undefined}
          style={[s.card,row && s.row,columns===2 && s.half,columns===4 && s.quarter]}>
          <View pointerEvents="none" style={[s.art,{backgroundColor:game.accent},row ? {width:artwork} : {height:artwork}]}>
            <View style={[s.illustration,{transform:[{scale:artwork/(row ? 238 : 190)}]}]}><game.Preview/></View>
          </View>
          <View style={s.body}>
            <Copy accessibilityRole="header" style={s.title}>{game.title}</Copy>
            {game.description && <Copy style={s.meta}>{game.description}</Copy>}
            {summary.best!==undefined && <View style={s.score}>
              <Copy style={s.meta}>{summary.mode ? `${summary.mode} · Best` : 'Best'}</Copy>
              <Copy style={s.number}>{summary.best}</Copy>
            </View>}
            {resume && <Copy style={s.meta}>{isDurable(game,summary,snapshot) ? 'Saved game' : 'Not saved yet'}</Copy>}
            {needsReview && <Copy style={s.meta}>Save needs attention</Copy>}
            <View style={s.launch}>
              <Button buttonRef={returning ? target : undefined} label={`${resume?'Continue':'Play'} ${game.title}`} onPress={()=>open(game,summary)}/>
            </View>
          </View>
        </View>;
      })}
    </View>
  </ScrollView>;
}
const s = StyleSheet.create({
  scroll:{width:'100%',paddingBottom:12,gap:12},
  grid:{width:'100%',gap:12},
  wide:{flexDirection:'row',flexWrap:'wrap',justifyContent:'space-between'},
  half:{width:'48.5%'},quarter:{width:'24%'},
  card:{borderWidth:1,borderColor:colors.line,borderRadius:18,overflow:'hidden',backgroundColor:colors.white},
  row:{flexDirection:'row'},
  art:{alignItems:'center',justifyContent:'center',overflow:'hidden'},
  illustration:{position:'absolute',width:238,height:190,alignItems:'center',justifyContent:'center'},
  body:{flexGrow:1,flexShrink:1,minWidth:0,padding:12,gap:6},
  title:{fontSize:21,lineHeight:26,fontWeight:'800'},
  meta:{color:colors.muted,fontSize:14,lineHeight:19},
  score:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:6,flexWrap:'wrap'},
  number:{fontWeight:'800',fontSize:17},
  launch:{marginTop:'auto',paddingTop:2},
});
