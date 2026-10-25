import React, { useEffect, useMemo, useRef, useState } from 'react';
import { PanResponder, Platform, Pressable, ScrollView, StyleSheet, View, type GestureResponderEvent } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { captureGeometryPath, captureTerritoryAtPoint, getCaptureMap, type CaptureMapId, type CaptureTerritoryDefinition, type CaptureTerritoryState } from '@little-game-hub/game-capture-globe';
import { Button, Copy, styles as uiStyles } from '../../components/ui';
import { BoardGameDialog } from '../../components/board-games/BoardGameDialog';
import { CaptureInWindowDialog } from './CaptureInWindowDialog';
import { clampMapTransform, updateMapGesture, resizeMapTransform, zoomMapAt, MAX_MAP_SCALE, type GestureStart, type MapSize, type MapTransform, type TouchPoint } from './gestures';
import { deriveRegionPerimeters, deriveRegionView, regionPerimeterPath, type RegionView } from './regionView';

import { CAPTURE_SEAT_COLORS as seatColors } from './actionGuidance';
import { installWebMapGestures } from './webMapGestures';
const LABEL_ZOOM=1.45;
const TOUCH_SIZE=48;
type MapWheelEvent={deltaY:number;deltaMode?:number;clientX?:number;clientY?:number;preventDefault:()=>void};
type WheelEventTarget={
  addEventListener:(type:'wheel',listener:(event:MapWheelEvent)=>void,options:{passive:false})=>void;
  removeEventListener:(type:'wheel',listener:(event:MapWheelEvent)=>void)=>void;
  getBoundingClientRect?:()=>{left:number;top:number};
};
export function installMapWheelZoom(node:WheelEventTarget,getViewport:()=>MapSize,update:(updater:(current:MapTransform)=>MapTransform)=>void,getContent:()=>MapSize=getViewport):()=>void{
  const onWheel=(event:MapWheelEvent)=>{event.preventDefault();if(!event.deltaY)return;const viewport=getViewport(),rect=node.getBoundingClientRect?.(),factor=event.deltaMode===1?16:event.deltaMode===2?viewport.height:1;
    const anchor={x:rect&&event.clientX!==undefined?event.clientX-rect.left:viewport.width/2,y:rect&&event.clientY!==undefined?event.clientY-rect.top:viewport.height/2};
    update(current=>zoomMapAt(current,current.scale*Math.exp(-Math.max(-240,Math.min(240,event.deltaY*factor))*.002),anchor,viewport,getContent()));};
  node.addEventListener('wheel',onWheel,{passive:false});
  return()=>node.removeEventListener('wheel',onWheel);
}
// Child-local coordinates jump when a touch crosses a label or marker. Use one window frame.
function points(event:GestureResponderEvent,origin:{x:number;y:number}):TouchPoint[]{return event.nativeEvent.touches.map(touch=>({id:touch.identifier,x:touch.pageX-origin.x,y:touch.pageY-origin.y}));}
function ownerIndex(owner:string,players:readonly string[]):number{return players.indexOf(owner);}
const pathCache=new WeakMap<CaptureTerritoryDefinition,string>();
function territoryPath(definition:CaptureTerritoryDefinition):string{const known=pathCache.get(definition);if(known)return known;const path=captureGeometryPath(definition.geometry);pathCache.set(definition,path);return path;}
function blend(base:string,overlay:string,amount:number):string{const channel=(value:string,index:number)=>parseInt(value.slice(index,index+2),16),mix=(index:number)=>Math.round(channel(base,index)*(1-amount)+channel(overlay,index)*amount).toString(16).padStart(2,'0');return`#${mix(1)}${mix(3)}${mix(5)}`;}
function routePaths(left:CaptureTerritoryDefinition,right:CaptureTerritoryDefinition,width:number):string{
  const {x:x1,y:y1}=left.center,{x:x2,y:y2}=right.center;if(Math.abs(x2-x1)<=width/2)return`M${x1} ${y1}L${x2} ${y2}`;
  const leftPoint=x1<x2?left:right,rightPoint=x1<x2?right:left,wrappedRight=rightPoint.center.x-width,fraction=leftPoint.center.x/(leftPoint.center.x-wrappedRight),edgeY=leftPoint.center.y+(rightPoint.center.y-leftPoint.center.y)*fraction;
  return`M${leftPoint.center.x} ${leftPoint.center.y}L0 ${edgeY}M${width} ${edgeY}L${rightPoint.center.x} ${rightPoint.center.y}`;
}
function labelIds(definitions:readonly CaptureTerritoryDefinition[],scale:number,fitScale:number,selected:string|null,legalTargets:readonly string[],largeLabels=false):Set<string>{
  if(scale<LABEL_ZOOM&&!largeLabels)return new Set();
  const byId=new Map(definitions.map(definition=>[definition.id,definition])),ordered:CaptureTerritoryDefinition[]=[],seen=new Set<string>();
  for(const id of [selected,...legalTargets,...definitions.map(definition=>definition.id)])if(id&&!seen.has(id)&&byId.has(id)){seen.add(id);ordered.push(byId.get(id)!);}
  const shown:CaptureTerritoryDefinition[]=[];
  for(const definition of ordered){const isSelected=definition.id===selected,collides=shown.some(other=>Math.abs(other.center.x-definition.center.x)*fitScale*scale<(largeLabels?116:96)&&Math.abs(other.center.y-definition.center.y)*fitScale*scale<(largeLabels?42:30));
    if(isSelected||!collides)shown.push(definition);}
  return new Set(shown.map(definition=>definition.id));
}

function controllerLabel(region:RegionView,players:readonly string[],viewerActorId:string|null):string{
  if(region.controllerActorId===null)return'Mixed control';
  if(region.controllerActorId===viewerActorId)return'Complete · You';
  const index=players.indexOf(region.controllerActorId);
  return index>=0?`Complete · Seat ${index+1}`:'Mixed control';
}

function ownershipLabel(region:RegionView,players:readonly string[],viewerActorId:string|null):string{
  if(viewerActorId!==null)return`You ${region.viewerOwned}/${region.total}`;
  const counts=region.ownership.filter(item=>item.count>0).map(item=>`S${players.indexOf(item.actorId)+1} ${item.count}`);
  if(region.otherOwned>0)counts.push(`Neutral ${region.otherOwned}`);
  return counts.length?counts.join(' · '):'No controller owns territory';
}

export function GlobeMap({mapId,territories,players,viewerActorId=null,selected,legalTargets=[],disabled=false,compact=false,inWindowControls=false,controlsOpen:controlledControlsOpen,controlsTriggerRef,onTerritory,onResetSelection,onControlsOpenChange,testID='capture-map'}:{
  mapId:CaptureMapId;territories:Readonly<Record<string,CaptureTerritoryState>>;players:readonly string[];selected:string|null;legalTargets?:readonly string[];disabled?:boolean;compact?:boolean;
  viewerActorId?:string|null;inWindowControls?:boolean;controlsOpen?:boolean;controlsTriggerRef?:React.Ref<View>;onTerritory:(id:string)=>void;onResetSelection?:()=>void;onControlsOpenChange?:(open:boolean,restoreFocus?:boolean)=>void;testID?:string;
}){
  const map=getCaptureMap(mapId),[viewport,setViewport]=useState({width:1,height:1}),[transform,setTransform]=useState({scale:1,x:0,y:0});
  const [viewMode,setViewMode]=useState<'owners'|'regions'>('owners'),[selectedRegionId,setSelectedRegionId]=useState<string|null>(null),[largeLabels,setLargeLabels]=useState(false),[localControlsOpen,setControlsOpen]=useState(false);
  const controlsOpen=controlledControlsOpen??localControlsOpen,inlineOpen=inWindowControls&&compact&&controlsOpen;
  const controlsObserver=useRef(onControlsOpenChange);controlsObserver.current=onControlsOpenChange;
  const priorDisabled=useRef(disabled);
  // Notify synchronously: Android may transfer focus before the Modal render commits.
  const changeControlsOpen=(open:boolean,restoreFocus=false)=>{controlsObserver.current?.(open,restoreFocus);setControlsOpen(open);};
  const viewportNode=useRef<View|null>(null),viewportRef=useRef(viewport),transformRef=useRef(transform);viewportRef.current=viewport;transformRef.current=transform;const gesture=useRef<GestureStart|null>(null),moved=useRef(false);
  const origin=useRef({x:0,y:0});
  const contentFor=(size:MapSize)=>{const fit=Math.min(size.width/map.width,size.height/map.height);return{width:map.width*fit,height:map.height*fit};};
  const contentRef=useRef(contentFor(viewport));contentRef.current=contentFor(viewport);
  const commitTransform=(next:MapTransform)=>{transformRef.current=next;setTransform(next);};
  const regionViews=useMemo(()=>deriveRegionView(map,territories,players,viewerActorId),[map,territories,players,viewerActorId]);
  const regionById=useMemo(()=>new Map(regionViews.map(region=>[region.id,region])),[regionViews]);
  const perimeterPaths=useMemo(()=>{const segments=deriveRegionPerimeters(map);return new Map(map.regions.map(region=>[region.id,regionPerimeterPath(segments[region.id]??[])]));},[map]);
  useEffect(()=>{
    if(Platform.OS!=='web')return;
    const node=viewportNode.current as unknown as WheelEventTarget|null;if(!node?.addEventListener)return;
    const stopWheel=installMapWheelZoom(node,()=>viewportRef.current,updater=>commitTransform(updater(transformRef.current)),()=>contentRef.current);
    const stopPointers=installWebMapGestures(node as unknown as HTMLElement,()=>viewportRef.current,()=>contentRef.current,()=>transformRef.current,commitTransform);
    return()=>{stopWheel();stopPointers();};
  },[]);
  useEffect(()=>{commitTransform({scale:1,x:0,y:0});setViewMode('owners');setSelectedRegionId(null);changeControlsOpen(false);},[mapId]);
  useEffect(()=>{if(!compact)changeControlsOpen(false);},[compact]);
  useEffect(()=>{if(disabled&&!priorDisabled.current)changeControlsOpen(false);priorDisabled.current=disabled;},[disabled]);
  useEffect(()=>()=>{controlsObserver.current?.(false);},[]);
  const responder=useMemo(()=>PanResponder.create({
    // Capture observes the next contact even when a child Pressable wins the responder.
    onStartShouldSetPanResponderCapture:event=>{if(!gesture.current&&(event?.nativeEvent?.touches?.length??0)===1)moved.current=false;return false;},
    onStartShouldSetPanResponder:event=>(event?.nativeEvent?.touches?.length??0)>=2,
    onMoveShouldSetPanResponder:(event,state)=>(event?.nativeEvent?.touches?.length??0)>=2||Math.max(Math.abs(state.dx),Math.abs(state.dy))>7,
    onPanResponderGrant:event=>{gesture.current={transform:transformRef.current,points:points(event,origin.current)};moved.current=true;},
    onPanResponderMove:event=>{const nextPoints=points(event,origin.current);if(!gesture.current||gesture.current.points.length!==nextPoints.length||gesture.current.points.some(point=>!nextPoints.some(next=>next.id===point.id)))gesture.current={transform:transformRef.current,points:nextPoints};
      commitTransform(updateMapGesture(gesture.current,nextPoints,viewport,contentRef.current));},
    onPanResponderRelease:()=>{gesture.current=null;},
    onPanResponderTerminate:()=>{gesture.current=null;},
    onPanResponderTerminationRequest:()=>false,
  }),[viewport.width,viewport.height]).panHandlers;
  const adjust=(factor:number)=>commitTransform(zoomMapAt(transformRef.current,transformRef.current.scale*factor,{x:viewport.width/2,y:viewport.height/2},viewport,contentRef.current));
  const fit=()=>commitTransform({scale:1,x:0,y:0});
  const reset=()=>{fit();setSelectedRegionId(null);onResetSelection?.();};
  const canvasWidth=viewport.width,canvasHeight=viewport.height,fitScale=Math.min(canvasWidth/map.width,canvasHeight/map.height),mapWidth=map.width*fitScale,mapHeight=map.height*fitScale,mapLeft=(canvasWidth-mapWidth)/2,mapTop=(canvasHeight-mapHeight)/2;
  const visibleLabels=labelIds(map.territories,transform.scale,fitScale,selected,legalTargets,largeLabels),hitSize=TOUCH_SIZE/transform.scale,markerSize=(largeLabels?34:24)/transform.scale,labelWidth=(largeLabels?116:96)/transform.scale;
  const markerPriority=(id:string)=>id===selected?2:legalTargets.includes(id)?1:0,definitions=[...map.territories].sort((left,right)=>markerPriority(left.id)-markerPriority(right.id));
  const controls=<>
    <View accessibilityRole="toolbar" accessibilityLabel="Map color view" testID="map-view-toggle" style={[styles.viewToggle,inlineOpen&&{alignSelf:'stretch'}]}>
      <Pressable accessibilityRole="button" accessibilityLabel="Owners view" accessibilityState={{selected:viewMode==='owners'}} onPress={()=>{setViewMode('owners');setSelectedRegionId(null);}} style={[styles.viewChoice,inlineOpen&&styles.inlineViewChoice,viewMode==='owners'&&styles.viewChoiceSelected]}><Copy style={[styles.viewChoiceText,viewMode==='owners'&&styles.viewChoiceTextSelected]}>OWNERS</Copy></Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel="Regions view" accessibilityState={{selected:viewMode==='regions'}} onPress={()=>setViewMode('regions')} style={[styles.viewChoice,inlineOpen&&styles.inlineViewChoice,viewMode==='regions'&&styles.viewChoiceSelected]}><Copy style={[styles.viewChoiceText,viewMode==='regions'&&styles.viewChoiceTextSelected]}>REGIONS</Copy></Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel="Larger map labels" accessibilityHint="Enlarge seat, troop and territory labels. S means seat; N means neutral." accessibilityState={{selected:largeLabels}} onPress={()=>setLargeLabels(value=>!value)} style={[styles.labelChoice,largeLabels&&styles.viewChoiceSelected]}><Copy style={[styles.viewChoiceText,{fontSize:17,lineHeight:22},largeLabels&&styles.viewChoiceTextSelected]}>Aa</Copy></Pressable>
    </View>
    {viewMode==='regions'&&<ScrollView testID="region-legend" horizontal showsHorizontalScrollIndicator accessibilityLabel="Region legend" style={styles.regionLegend} contentContainerStyle={styles.regionLegendContent}>
      {regionViews.map(region=>{const selectedRegion=selectedRegionId===region.id,ownership=ownershipLabel(region,players,viewerActorId),controller=controllerLabel(region,players,viewerActorId);return <Pressable key={region.id} testID={`region-legend-${region.id}`} accessibilityRole="button" accessibilityState={{selected:selectedRegion}} accessibilityLabel={`${region.name}, +${region.bonus} troops per turn, ${ownership}, ${controller}`} onPress={()=>setSelectedRegionId(current=>current===region.id?null:region.id)} style={[styles.regionCard,{borderColor:region.color},selectedRegion&&styles.regionCardSelected]}>
        <View style={[styles.regionSwatch,{backgroundColor:region.color}]}/><View style={styles.regionCardCopy}><Copy numberOfLines={1} style={styles.regionName}>{region.name}</Copy><Copy numberOfLines={1} style={styles.regionBonus}>+{region.bonus} troops/turn</Copy><Copy numberOfLines={1} style={styles.regionOwnership}>{ownership} · {controller}</Copy></View>
      </Pressable>;})}
    </ScrollView>}
    <View testID="map-command-rail" style={[styles.commandRail,inlineOpen&&{paddingLeft:0,justifyContent:'space-between',gap:0}]}>
      {!inlineOpen&&<View style={styles.readout}><Copy numberOfLines={1} style={styles.readoutTitle}>{map.name.toUpperCase()}</Copy><Copy style={styles.readoutScale}>{transform.scale.toFixed(1)}× · Drag / pinch</Copy></View>}
      <Pressable accessibilityRole="button" accessibilityLabel="Zoom in" accessibilityState={{disabled:transform.scale>=MAX_MAP_SCALE}} disabled={transform.scale>=MAX_MAP_SCALE} onPress={()=>adjust(1.2)} style={styles.commandButton}><Copy style={styles.zoomText}>+</Copy></Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel="Zoom out" accessibilityState={{disabled:transform.scale<=1}} disabled={transform.scale<=1} onPress={()=>adjust(0.84)} style={styles.commandButton}><Copy style={styles.zoomText}>−</Copy></Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel="Fit map" onPress={fit} style={styles.commandButton}><Copy style={styles.commandText}>FIT</Copy></Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel="Reset map and selection" onPress={reset} style={styles.commandButton}><Copy style={styles.commandText}>RESET</Copy></Pressable>
    </View>
  </>;
  return <View testID={`${testID}-shell`} style={styles.shell}>
    <View testID={`${testID}-content`} pointerEvents={inlineOpen?'none':'auto'} accessibilityElementsHidden={inlineOpen} importantForAccessibility={inlineOpen?'no-hide-descendants':'auto'} style={{flex:1,minHeight:0,gap:5}}>
    <View ref={viewportNode} testID={testID} onLayout={({nativeEvent:{layout}})=>{const next={width:Math.max(1,layout.width),height:Math.max(1,layout.height)};const previousContent=contentRef.current;setViewport(next);viewportRef.current=next;contentRef.current=contentFor(next);commitTransform(resizeMapTransform(transformRef.current,next,previousContent,contentRef.current));viewportNode.current?.measureInWindow((x,y)=>{origin.current={x,y};});}}
      {...(Platform.OS==='web'?{}:responder)} style={[styles.viewport,Platform.OS==='web'?({touchAction:'none'} as never):undefined]} accessibilityLabel={`${map.name} map. Pinch or use zoom controls, drag to pan, and tap a territory.`}>
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>{[1,2,3,4,5,6,7].map(index=><View key={`v-${index}`} style={[styles.gridVertical,{left:viewport.width*index/8}]}/>)}{[1,2,3,4].map(index=><View key={`h-${index}`} style={[styles.gridHorizontal,{top:viewport.height*index/5}]}/>)}</View>
      <View testID="capture-map-canvas" pointerEvents="box-none" style={[styles.canvas,{width:canvasWidth,height:canvasHeight,transform:[{translateX:transform.x},{translateY:transform.y},{scale:transform.scale}]}]}>
        <View testID="capture-map-geography" pointerEvents="none" style={[styles.plotFrame,{left:mapLeft,top:mapTop,width:mapWidth,height:mapHeight}]}/>
        <Svg pointerEvents="none" width={mapWidth} height={mapHeight} viewBox={`0 0 ${map.width} ${map.height}`} style={[styles.vectorMap,{left:mapLeft,top:mapTop}]}>
          {map.territories.map(territory=>{const region=regionById.get(territory.regionId)!,territoryState=territories[territory.id],seat=territoryState?ownerIndex(territoryState.owner,players):-1,owner=seat<0?'#68736c':seatColors[seat]!,regionSelected=selectedRegionId===territory.regionId;
            const ownerFill=blend(map.regions.find(value=>value.id===territory.regionId)!.color,owner,seat<0?.2:.42),regionFill=selectedRegionId&& !regionSelected?blend(region.color,'#102c2e',.68):regionSelected?blend(region.color,'#ffffff',.08):region.color;
            return <Path key={`${territory.id}:shape`} testID={`capture-shape-${territory.id}`} d={territoryPath(territory)} fill={viewMode==='regions'?regionFill:ownerFill} fillRule="evenodd" clipRule="evenodd" stroke="#efe3b9" strokeOpacity={viewMode==='regions'?.7:1} strokeWidth={(viewMode==='regions'?.62:1.15)/fitScale}/>;})}
          {map.routes.map(([leftId,rightId])=>{const territory=map.territories.find(value=>value.id===leftId)!,other=map.territories.find(value=>value.id===rightId)!;return <Path key={`${leftId}:${rightId}`} testID={`capture-route-${[leftId,rightId].sort().join(':')}`} d={map.routeGeometry?.[[leftId,rightId].sort().join(':')]?.map(segment=>segment.map((point,index)=>`${index?'L':'M'}${point.x} ${point.y}`).join('')).join('')??routePaths(territory,other,map.width)} fill="none" stroke="#e5c66f" strokeWidth={1.5/fitScale} strokeDasharray={`${5/fitScale} ${4/fitScale}`}/>;})}
          {viewMode==='regions'&&regionViews.map(region=><Path key={`${region.id}:perimeter`} testID={`region-perimeter-${region.id}`} d={perimeterPaths.get(region.id)??''} fill="none" stroke={selectedRegionId===region.id?'#ffffff':'#f1d48a'} strokeOpacity={selectedRegionId!==null&&selectedRegionId!==region.id ? 0.42 : 1} strokeWidth={(selectedRegionId===region.id?3.4:2.15)/fitScale} strokeLinecap="round" strokeLinejoin="round"/>)}
        </Svg>
        <Pressable accessible={false} testID="capture-map-hit-surface" disabled={disabled} onPress={event=>{if(moved.current)return;const x=event.nativeEvent.locationX/fitScale,y=event.nativeEvent.locationY/fitScale,target=captureTerritoryAtPoint(map,{x,y});if(target)onTerritory(target.id);}} style={[styles.hitSurface,{left:mapLeft,top:mapTop,width:mapWidth,height:mapHeight}]}/>
        {definitions.map(definition=>{const territory=territories[definition.id];if(!territory)return null;const seat=ownerIndex(territory.owner,players),neutral=seat<0,isSelected=selected===definition.id,legal=legalTargets.includes(definition.id),centerX=mapLeft+definition.center.x*fitScale,centerY=mapTop+definition.center.y*fitScale,left=Math.max(0,Math.min(canvasWidth-hitSize,centerX-hitSize/2)),top=Math.max(0,Math.min(canvasHeight-hitSize,centerY-hitSize/2)),markerOffset={transform:[{translateX:centerX-(left+hitSize/2)},{translateY:centerY-(top+hitSize/2)}]};
          return <Pressable key={definition.id} testID={`territory-${definition.id}`} accessibilityRole="button"
            accessibilityLabel={`${definition.name}, ${neutral?'neutral buffer':`seat ${seat+1}`}, ${territory.troops} troop${territory.troops===1?'':'s'}${legal?', legal target':''}`}
            accessibilityState={{selected:isSelected,disabled}} disabled={disabled} onPress={()=>{if(!moved.current)onTerritory(definition.id);}}
            style={({pressed})=>[styles.territory,{left,top,width:hitSize,height:hitSize,opacity:pressed?.7:1}]}>
            {(isSelected||legal)&&<View pointerEvents="none" style={[styles.markerHalo,{width:28/transform.scale,height:28/transform.scale,borderRadius:14/transform.scale,borderWidth:(isSelected?3:2)/transform.scale,borderColor:isSelected?'#fff3c4':'#ffd666'},markerOffset]}/>}
            <View testID={`capture-marker-${definition.id}`} pointerEvents="none" style={[styles.marker,{minWidth:markerSize,height:markerSize,borderRadius:5/transform.scale,paddingHorizontal:2/transform.scale,borderWidth:1.4/transform.scale,backgroundColor:neutral?'#68736c':seatColors[seat]},markerOffset]}><Copy testID={`capture-owner-${definition.id}`} allowFontScaling={false} style={[styles.troops,{fontSize:(largeLabels?11:8)/transform.scale,lineHeight:(largeLabels?12:9)/transform.scale}]}>{neutral?'N':`S${seat+1}`}</Copy><Copy testID={`capture-troops-${definition.id}`} allowFontScaling={false} style={[styles.troops,{fontSize:(largeLabels?15:11)/transform.scale,lineHeight:(largeLabels?16:12)/transform.scale}]}>{territory.troops}</Copy></View>
            {visibleLabels.has(definition.id)&&<Copy testID={`territory-label-${definition.id}`} allowFontScaling={false} numberOfLines={2} pointerEvents="none" style={[styles.name,Platform.OS==='web'?({maxWidth:'none'} as never):undefined,{width:labelWidth,left:(hitSize-labelWidth)/2,top:hitSize/2+markerSize/2+2/transform.scale,paddingHorizontal:3/transform.scale,paddingVertical:1/transform.scale,borderRadius:3/transform.scale,fontSize:(largeLabels?14:12)/transform.scale,lineHeight:(largeLabels?16:14)/transform.scale},markerOffset]}>{definition.name}</Copy>}
          </Pressable>;
        })}
      </View>
    </View>
    {compact?(inWindowControls?<Pressable ref={controlsTriggerRef} testID="capture-map-controls-trigger" accessibilityRole="button" accessibilityLabel="Map controls" onPress={()=>changeControlsOpen(true)} style={[uiStyles.button,uiStyles.secondary]}><Copy style={[uiStyles.buttonText,{color:'#243b44'}]}>Map controls</Copy></Pressable>:<Button label="Map controls" secondary onPress={()=>changeControlsOpen(true)}/>):controls}
    </View>
    {compact&&controlsOpen&&(inWindowControls?<CaptureInWindowDialog compact title="Map controls" onClose={()=>changeControlsOpen(false,true)}>{controls}</CaptureInWindowDialog>:<BoardGameDialog title="Map controls" onClose={()=>changeControlsOpen(false)}>{controls}</BoardGameDialog>)}
  </View>;
}

const styles=StyleSheet.create({
  shell:{flex:1,minHeight:0,width:'100%',gap:5},viewport:{flex:1,minHeight:0,width:'100%',overflow:'hidden',borderRadius:10,borderWidth:3,borderColor:'#263d38',backgroundColor:'#102c2e'},
  canvas:{position:'absolute',left:0,top:0},plotFrame:{position:'absolute',borderWidth:1,borderColor:'#73908766'},vectorMap:{position:'absolute'},hitSurface:{position:'absolute',backgroundColor:'transparent'},
  gridVertical:{position:'absolute',top:0,bottom:0,width:1,backgroundColor:'#6d8c8330'},gridHorizontal:{position:'absolute',left:0,right:0,height:1,backgroundColor:'#6d8c8330'},
  territory:{position:'absolute',alignItems:'center',justifyContent:'center'},markerHalo:{position:'absolute',borderStyle:'solid'},marker:{alignItems:'center',justifyContent:'center',borderColor:'#fff4d1'},troops:{color:'#fffdf0',fontWeight:'900',textAlign:'center',textShadowColor:'#101a18',textShadowRadius:2},
  name:{position:'absolute',textAlign:'center',fontWeight:'900',color:'#fff6d9',backgroundColor:'#162723ed',borderWidth:1,borderColor:'#c7b982',letterSpacing:.15},
  viewToggle:{height:48,minHeight:48,flexDirection:'row',alignSelf:'center',borderRadius:8,borderWidth:1,borderColor:'#344b45',backgroundColor:'#1a2d29',overflow:'hidden'},labelChoice:{minWidth:64,minHeight:48,alignItems:'center',justifyContent:'center',borderLeftWidth:1,borderColor:'#344b45'},viewChoice:{minWidth:100,minHeight:48,paddingHorizontal:16,alignItems:'center',justifyContent:'center'},viewChoiceSelected:{backgroundColor:'#ded5b7'},viewChoiceText:{fontSize:11,lineHeight:14,fontWeight:'900',letterSpacing:.8,color:'#bfcfc7'},viewChoiceTextSelected:{color:'#172824'},
  inlineViewChoice:{minWidth:64,paddingHorizontal:6,flex:1},
  regionLegend:{flexGrow:0,maxHeight:78,width:'100%'},regionLegendContent:{gap:6,paddingHorizontal:2},regionCard:{width:178,minHeight:72,flexDirection:'row',alignItems:'stretch',borderRadius:8,borderWidth:2,backgroundColor:'#1a2d29',overflow:'hidden'},regionCardSelected:{borderColor:'#ffffff',borderWidth:3},regionSwatch:{width:12},regionCardCopy:{flex:1,minWidth:0,justifyContent:'center',paddingHorizontal:8,paddingVertical:4},regionName:{fontSize:12,lineHeight:14,fontWeight:'900',color:'#fff6d9'},regionBonus:{fontSize:12,lineHeight:14,fontWeight:'900',color:'#f0d27f'},regionOwnership:{fontSize:11,lineHeight:14,fontWeight:'700',color:'#bdcec6'},
  commandRail:{height:48,width:'100%',flexDirection:'row',gap:4,alignItems:'stretch',paddingLeft:8,borderRadius:8,backgroundColor:'#1a2d29',borderWidth:1,borderColor:'#344b45',overflow:'hidden'},readout:{flex:1,minWidth:0,justifyContent:'center'},readoutTitle:{fontSize:9,lineHeight:11,fontWeight:'900',letterSpacing:.8,color:'#e9dcad'},readoutScale:{fontSize:11,lineHeight:14,fontWeight:'800',color:'#86aa9d'},
  commandButton:{width:48,minHeight:48,alignItems:'center',justifyContent:'center',backgroundColor:'#ded5b7',borderLeftWidth:1,borderColor:'#42544c'},zoomText:{fontSize:25,lineHeight:28,fontWeight:'900',color:'#172824'},commandText:{fontSize:10,lineHeight:12,fontWeight:'900',letterSpacing:.3,color:'#172824'},
});
