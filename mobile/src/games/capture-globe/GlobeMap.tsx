import React, { useEffect, useMemo, useRef, useState } from 'react';
import { PanResponder, Platform, Pressable, StyleSheet, View, type GestureResponderEvent } from 'react-native';
import { getCaptureMap, type CaptureMapId, type CaptureTerritoryDefinition, type CaptureTerritoryState } from '@little-game-hub/game-capture-globe';
import { Copy } from '../../components/ui';
import { clampMapTransform, updateMapGesture, type GestureStart, type MapSize, type MapTransform, type TouchPoint } from './gestures';

const seatColors=['#a44a3c','#3f6f8f','#67724c','#a66f2f','#76558a','#2d7c73','#a44f77','#56616b'];
const LABEL_ZOOM=1.45;
const TOUCH_SIZE=48;
type WheelEventTarget={
  addEventListener:(type:'wheel',listener:(event:{deltaY:number;preventDefault:()=>void})=>void,options:{passive:false})=>void;
  removeEventListener:(type:'wheel',listener:(event:{deltaY:number;preventDefault:()=>void})=>void)=>void;
};
export function installMapWheelZoom(node:WheelEventTarget,getViewport:()=>MapSize,update:(updater:(current:MapTransform)=>MapTransform)=>void):()=>void{
  const onWheel=(event:{deltaY:number;preventDefault:()=>void})=>{event.preventDefault();update(current=>clampMapTransform({...current,scale:current.scale*(event.deltaY<0?1.15:.87)},getViewport()));};
  node.addEventListener('wheel',onWheel,{passive:false});
  return()=>node.removeEventListener('wheel',onWheel);
}
function points(event:GestureResponderEvent):TouchPoint[]{return event.nativeEvent.touches.map(touch=>({id:touch.identifier,x:touch.locationX,y:touch.locationY}));}
function ownerIndex(owner:string,players:readonly string[]):number{return players.indexOf(owner);}
function polygonStrips(points:readonly {x:number;y:number}[],step=3):Array<{left:number;top:number;width:number;height:number}>{
  const minY=Math.min(...points.map(point=>point.y)),maxY=Math.max(...points.map(point=>point.y)),strips:Array<{left:number;top:number;width:number;height:number}>=[];
  for(let top=minY;top<maxY;top+=step){const y=Math.min(maxY-.01,top+step/2),crossings:number[]=[];
    for(let index=0;index<points.length;index+=1){const left=points[index]!,right=points[(index+1)%points.length]!;
      if((left.y<=y&&right.y>y)||(right.y<=y&&left.y>y))crossings.push(left.x+(y-left.y)*(right.x-left.x)/(right.y-left.y));}
    crossings.sort((a,b)=>a-b);for(let index=0;index+1<crossings.length;index+=2)strips.push({left:crossings[index]!,top,width:Math.max(.5,crossings[index+1]!-crossings[index]!),height:Math.min(step,maxY-top)+.5});
  }return strips;
}
type PolygonLayerProps={testID:string;points:readonly {x:number;y:number}[];regionColor:string;ownerColor:string;neutral:boolean};
const PolygonLayer=React.memo(function PolygonLayer({testID,points,regionColor,ownerColor,neutral}:PolygonLayerProps){
  const strips=polygonStrips(points);return <View testID={testID} pointerEvents="none" style={StyleSheet.absoluteFill}>
    {strips.map((strip,index)=><View key={`region-${index}`} style={[styles.polygonStrip,strip,{backgroundColor:regionColor}]}/>)}
    {strips.map((strip,index)=><View key={`owner-${index}`} style={[styles.polygonStrip,strip,{backgroundColor:ownerColor,opacity:neutral?.2:.42}]}/>)}
    {points.map((point,index)=>{const next=points[(index+1)%points.length]!,distance=Math.hypot(next.x-point.x,next.y-point.y),angle=Math.atan2(next.y-point.y,next.x-point.x)*180/Math.PI;
      return <View key={`edge-${index}`} style={[styles.coastEdge,{left:point.x,top:point.y,width:distance,transform:[{rotate:`${angle}deg`}]}]}/>;})}
  </View>;
},(left,right)=>left.testID===right.testID&&left.regionColor===right.regionColor&&left.ownerColor===right.ownerColor&&left.neutral===right.neutral&&left.points.length===right.points.length&&left.points.every((point,index)=>point.x===right.points[index]?.x&&point.y===right.points[index]?.y));
function labelIds(definitions:readonly CaptureTerritoryDefinition[],scale:number,fitScale:number,selected:string|null,legalTargets:readonly string[]):Set<string>{
  if(scale<LABEL_ZOOM)return new Set();
  const byId=new Map(definitions.map(definition=>[definition.id,definition])),ordered:CaptureTerritoryDefinition[]=[],seen=new Set<string>();
  for(const id of [selected,...legalTargets,...definitions.map(definition=>definition.id)])if(id&&!seen.has(id)&&byId.has(id)){seen.add(id);ordered.push(byId.get(id)!);}
  const shown:CaptureTerritoryDefinition[]=[];
  for(const definition of ordered){const isSelected=definition.id===selected,collides=shown.some(other=>Math.abs(other.center.x-definition.center.x)*fitScale*scale<82&&Math.abs(other.center.y-definition.center.y)*fitScale*scale<25);
    if(isSelected||!collides)shown.push(definition);}
  return new Set(shown.map(definition=>definition.id));
}

export function GlobeMap({mapId,territories,players,selected,legalTargets=[],disabled=false,onTerritory,onResetSelection,testID='capture-map'}:{
  mapId:CaptureMapId;territories:Readonly<Record<string,CaptureTerritoryState>>;players:readonly string[];selected:string|null;legalTargets?:readonly string[];disabled?:boolean;
  onTerritory:(id:string)=>void;onResetSelection?:()=>void;testID?:string;
}){
  const map=getCaptureMap(mapId),[viewport,setViewport]=useState({width:1,height:1}),[transform,setTransform]=useState({scale:1,x:0,y:0});
  const viewportNode=useRef<View|null>(null),viewportRef=useRef(viewport),transformRef=useRef(transform);viewportRef.current=viewport;transformRef.current=transform;const gesture=useRef<GestureStart|null>(null),moved=useRef(false);
  useEffect(()=>{
    if(Platform.OS!=='web')return;
    const node=viewportNode.current as unknown as WheelEventTarget|null;if(!node?.addEventListener)return;
    return installMapWheelZoom(node,()=>viewportRef.current,setTransform);
  },[]);
  const responder=useMemo(()=>PanResponder.create({
    onStartShouldSetPanResponder:event=>(event?.nativeEvent?.touches?.length??0)>=2,
    onMoveShouldSetPanResponder:(event,state)=>(event?.nativeEvent?.touches?.length??0)>=2||Math.max(Math.abs(state.dx),Math.abs(state.dy))>7,
    onPanResponderGrant:event=>{gesture.current={transform:transformRef.current,points:points(event)};moved.current=true;},
    onPanResponderMove:event=>{const nextPoints=points(event);if(!gesture.current||gesture.current.points.length!==nextPoints.length)gesture.current={transform:transformRef.current,points:nextPoints};
      setTransform(updateMapGesture(gesture.current,nextPoints,viewport));},
    onPanResponderRelease:()=>{gesture.current=null;setTimeout(()=>{moved.current=false;},0);},
    onPanResponderTerminate:()=>{gesture.current=null;setTimeout(()=>{moved.current=false;},0);},
    onPanResponderTerminationRequest:()=>false,
  }),[viewport.width,viewport.height]).panHandlers;
  const adjust=(factor:number)=>setTransform(current=>clampMapTransform({...current,scale:current.scale*factor},viewport));
  const fit=()=>setTransform({scale:1,x:0,y:0});
  const reset=()=>{fit();onResetSelection?.();};
  const canvasWidth=viewport.width,canvasHeight=viewport.height,fitScale=Math.min(canvasWidth/map.width,canvasHeight/map.height),mapWidth=map.width*fitScale,mapHeight=map.height*fitScale,mapLeft=(canvasWidth-mapWidth)/2,mapTop=(canvasHeight-mapHeight)/2;
  const visibleLabels=labelIds(map.territories,transform.scale,fitScale,selected,legalTargets),hitSize=TOUCH_SIZE/transform.scale,markerSize=18/transform.scale,labelWidth=84/transform.scale;
  const markerPriority=(id:string)=>id===selected?2:legalTargets.includes(id)?1:0,definitions=[...map.territories].sort((left,right)=>markerPriority(left.id)-markerPriority(right.id));
  const nearest=(x:number,y:number,fallback:string)=>map.territories.reduce((best,definition)=>Math.hypot(definition.center.x*fitScale+mapLeft-x,definition.center.y*fitScale+mapTop-y)<Math.hypot(best.center.x*fitScale+mapLeft-x,best.center.y*fitScale+mapTop-y)?definition:best,map.territories.find(definition=>definition.id===fallback)!);
  return <View testID={`${testID}-shell`} style={styles.shell}>
    <View ref={viewportNode} testID={testID} onLayout={({nativeEvent:{layout}})=>{const next={width:Math.max(1,layout.width),height:Math.max(1,layout.height)};setViewport(next);setTransform(current=>clampMapTransform(current,next));}}
      {...responder} style={[styles.viewport,Platform.OS==='web'?({touchAction:'none'} as never):undefined]} accessibilityLabel={`${map.name} map. Pinch or use zoom controls, drag to pan, and tap a territory.`}>
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>{[1,2,3,4,5,6,7].map(index=><View key={`v-${index}`} style={[styles.gridVertical,{left:viewport.width*index/8}]}/>)}{[1,2,3,4].map(index=><View key={`h-${index}`} style={[styles.gridHorizontal,{top:viewport.height*index/5}]}/>)}</View>
      <View testID="capture-map-canvas" pointerEvents="box-none" style={[styles.canvas,{width:canvasWidth,height:canvasHeight,transform:[{translateX:transform.x},{translateY:transform.y},{scale:transform.scale}]}]}>
        <View testID="capture-map-geography" pointerEvents="none" style={[styles.plotFrame,{left:mapLeft,top:mapTop,width:mapWidth,height:mapHeight}]}/>
        {map.territories.map(territory=>{const territoryPoints=territory.points.map(point=>({x:mapLeft+point.x*fitScale,y:mapTop+point.y*fitScale})),region=map.regions.find(value=>value.id===territory.regionId)!,territoryState=territories[territory.id],seat=territoryState?ownerIndex(territoryState.owner,players):-1;
          return <PolygonLayer key={`${territory.id}:shape`} testID={`capture-shape-${territory.id}`} points={territoryPoints} regionColor={region.color} ownerColor={seat<0?'#68736c':seatColors[seat]!} neutral={seat<0}/>;})}
        {map.routes.map(([leftId,rightId])=>{const territory=map.territories.find(value=>value.id===leftId)!,other=map.territories.find(value=>value.id===rightId)!,x1=mapLeft+territory.center.x*fitScale,y1=mapTop+territory.center.y*fitScale,x2=mapLeft+other.center.x*fitScale,y2=mapTop+other.center.y*fitScale,distance=Math.hypot(x2-x1,y2-y1),angle=Math.atan2(y2-y1,x2-x1)*180/Math.PI;
          return <View key={`${leftId}:${rightId}`} pointerEvents="none" style={[styles.route,{left:x1,top:y1,width:distance,transform:[{rotate:`${angle}deg`}]}]}/>;})}
        {definitions.map(definition=>{const territory=territories[definition.id];if(!territory)return null;const seat=ownerIndex(territory.owner,players),neutral=seat<0,isSelected=selected===definition.id,legal=legalTargets.includes(definition.id),left=mapLeft+definition.center.x*fitScale-hitSize/2,top=mapTop+definition.center.y*fitScale-hitSize/2;
          return <Pressable key={definition.id} testID={`territory-${definition.id}`} accessibilityRole="button"
            accessibilityLabel={`${definition.name}, ${neutral?'neutral buffer':`seat ${seat+1}`}, ${territory.troops} troop${territory.troops===1?'':'s'}${legal?', legal target':''}`}
            accessibilityState={{selected:isSelected,disabled}} disabled={disabled} onPress={event=>{if(moved.current)return;const x=event?.nativeEvent?.locationX,y=event?.nativeEvent?.locationY,target=Number.isFinite(x)&&Number.isFinite(y)?nearest(left+x!,top+y!,definition.id):definition;onTerritory(target.id);}}
            style={({pressed})=>[styles.territory,{left,top,width:hitSize,height:hitSize,opacity:pressed?.7:1}]}>
            {(isSelected||legal)&&<View pointerEvents="none" style={[styles.markerHalo,{width:28/transform.scale,height:28/transform.scale,borderRadius:14/transform.scale,borderWidth:(isSelected?3:2)/transform.scale,borderColor:isSelected?'#fff3c4':'#ffd666'}]}/>}
            <View pointerEvents="none" style={[styles.marker,{width:markerSize,height:markerSize,borderRadius:markerSize/2,borderWidth:1.4/transform.scale,backgroundColor:neutral?'#68736c':seatColors[seat]}]}><Copy allowFontScaling={false} style={[styles.troops,{fontSize:10/transform.scale,lineHeight:12/transform.scale}]}>{territory.troops}</Copy></View>
            {visibleLabels.has(definition.id)&&<Copy testID={`territory-label-${definition.id}`} allowFontScaling={false} numberOfLines={2} pointerEvents="none" style={[styles.name,{width:labelWidth,left:(hitSize-labelWidth)/2,top:hitSize/2+12/transform.scale,paddingHorizontal:3/transform.scale,paddingVertical:1/transform.scale,borderRadius:3/transform.scale,fontSize:9/transform.scale,lineHeight:10/transform.scale}]}>{definition.name}</Copy>}
          </Pressable>;
        })}
      </View>
    </View>
    <View testID="map-command-rail" style={styles.commandRail}>
      <View style={styles.readout}><Copy numberOfLines={1} style={styles.readoutTitle}>{map.name.toUpperCase()}</Copy><Copy style={styles.readoutScale}>{transform.scale.toFixed(1)}× // MAP</Copy></View>
      <Pressable accessibilityRole="button" accessibilityLabel="Zoom in" onPress={()=>adjust(1.2)} style={styles.commandButton}><Copy style={styles.zoomText}>+</Copy></Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel="Zoom out" onPress={()=>adjust(0.84)} style={styles.commandButton}><Copy style={styles.zoomText}>−</Copy></Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel="Fit map" onPress={fit} style={styles.commandButton}><Copy style={styles.commandText}>FIT</Copy></Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel="Reset map and selection" onPress={reset} style={styles.commandButton}><Copy style={styles.commandText}>RESET</Copy></Pressable>
    </View>
  </View>;
}

const styles=StyleSheet.create({
  shell:{flex:1,minHeight:0,width:'100%',gap:5},viewport:{flex:1,minHeight:0,width:'100%',overflow:'hidden',borderRadius:10,borderWidth:3,borderColor:'#263d38',backgroundColor:'#102c2e'},
  canvas:{position:'absolute',left:0,top:0},plotFrame:{position:'absolute',borderWidth:1,borderColor:'#73908766'},polygonStrip:{position:'absolute'},coastEdge:{position:'absolute',height:1.4,backgroundColor:'#efe3b9',transformOrigin:'left center'},route:{position:'absolute',height:0,borderTopWidth:1.5,borderStyle:'dashed',borderColor:'#e5c66f',transformOrigin:'left center'},
  gridVertical:{position:'absolute',top:0,bottom:0,width:1,backgroundColor:'#6d8c8330'},gridHorizontal:{position:'absolute',left:0,right:0,height:1,backgroundColor:'#6d8c8330'},
  territory:{position:'absolute',alignItems:'center',justifyContent:'center'},markerHalo:{position:'absolute',borderStyle:'solid'},marker:{alignItems:'center',justifyContent:'center',borderColor:'#fff4d1'},troops:{color:'#fffdf0',fontWeight:'900',textAlign:'center',textShadowColor:'#101a18',textShadowRadius:2},
  name:{position:'absolute',textAlign:'center',fontWeight:'900',color:'#fff6d9',backgroundColor:'#162723ed',borderWidth:1,borderColor:'#c7b982',letterSpacing:.15},
  commandRail:{height:48,width:'100%',flexDirection:'row',gap:4,alignItems:'stretch',paddingLeft:8,borderRadius:8,backgroundColor:'#1a2d29',borderWidth:1,borderColor:'#344b45',overflow:'hidden'},readout:{flex:1,minWidth:0,justifyContent:'center'},readoutTitle:{fontSize:9,lineHeight:11,fontWeight:'900',letterSpacing:.8,color:'#e9dcad'},readoutScale:{fontSize:9,lineHeight:11,fontWeight:'800',color:'#86aa9d'},
  commandButton:{width:48,minHeight:48,alignItems:'center',justifyContent:'center',backgroundColor:'#ded5b7',borderLeftWidth:1,borderColor:'#42544c'},zoomText:{fontSize:25,lineHeight:28,fontWeight:'900',color:'#172824'},commandText:{fontSize:10,lineHeight:12,fontWeight:'900',letterSpacing:.3,color:'#172824'},
});
