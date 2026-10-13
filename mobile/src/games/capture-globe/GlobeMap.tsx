import React, { useMemo, useRef, useState } from 'react';
import { PanResponder, Platform, Pressable, StyleSheet, View, type GestureResponderEvent } from 'react-native';
import { getCaptureMap, type CaptureMapId, type CaptureTerritoryState } from '@little-game-hub/game-capture-globe';
import { Copy } from '../../components/ui';
import { clampMapTransform, updateMapGesture, type GestureStart, type TouchPoint } from './gestures';

const seatColors=['#a44a3c','#3f6f8f','#67724c','#a66f2f','#76558a','#2d7c73','#a44f77','#56616b'];
const seatGlyphs=['●','◆','▲','■','✚','⬟','★','✦'];
function points(event:GestureResponderEvent):TouchPoint[]{return event.nativeEvent.touches.map(touch=>({id:touch.identifier,x:touch.locationX,y:touch.locationY}));}
function ownerIndex(owner:string,players:readonly string[]):number{return players.indexOf(owner);}

export function GlobeMap({mapId,territories,players,selected,legalTargets=[],disabled=false,onTerritory,onResetSelection,testID='capture-map'}:{
  mapId:CaptureMapId;territories:Readonly<Record<string,CaptureTerritoryState>>;players:readonly string[];selected:string|null;legalTargets?:readonly string[];disabled?:boolean;
  onTerritory:(id:string)=>void;onResetSelection?:()=>void;testID?:string;
}){
  const map=getCaptureMap(mapId),[viewport,setViewport]=useState({width:1,height:1}),[transform,setTransform]=useState({scale:1,x:0,y:0});
  const transformRef=useRef(transform);transformRef.current=transform;const gesture=useRef<GestureStart|null>(null),moved=useRef(false);
  const responder=useMemo(()=>PanResponder.create({
    onStartShouldSetPanResponder:event=>event.nativeEvent.touches.length>=2,
    onMoveShouldSetPanResponder:(event,state)=>event.nativeEvent.touches.length>=2||Math.max(Math.abs(state.dx),Math.abs(state.dy))>7,
    onPanResponderGrant:event=>{gesture.current={transform:transformRef.current,points:points(event)};moved.current=true;},
    onPanResponderMove:event=>{const nextPoints=points(event);if(!gesture.current||gesture.current.points.length!==nextPoints.length)gesture.current={transform:transformRef.current,points:nextPoints};
      setTransform(updateMapGesture(gesture.current,nextPoints,viewport));},
    onPanResponderRelease:()=>{gesture.current=null;setTimeout(()=>{moved.current=false;},0);},
    onPanResponderTerminate:()=>{gesture.current=null;setTimeout(()=>{moved.current=false;},0);},
    onPanResponderTerminationRequest:()=>false,
  }),[viewport.width,viewport.height]).panHandlers;
  const adjust=(factor:number)=>setTransform(current=>clampMapTransform({...current,scale:current.scale*factor},viewport));
  const fit=()=>{setTransform({scale:1,x:0,y:0});onResetSelection?.();};
  const wheelProps:Record<string,unknown>=Platform.OS==='web'?{onWheel:(event:{preventDefault?:()=>void;deltaY?:number;nativeEvent?:{deltaY?:number}})=>{event.preventDefault?.();adjust((event.deltaY??event.nativeEvent?.deltaY??0)<0?1.15:0.87);}}:{};
  const canvasWidth=viewport.width,canvasHeight=viewport.height;
  return <View testID={testID} onLayout={({nativeEvent:{layout}})=>{const next={width:Math.max(1,layout.width),height:Math.max(1,layout.height)};setViewport(next);setTransform(current=>clampMapTransform(current,next));}}
    {...responder} {...wheelProps} style={[styles.viewport,Platform.OS==='web'?({touchAction:'none'} as never):undefined]} accessibilityLabel={`${map.name} map. Pinch or use zoom controls, drag to pan, and tap a territory.`}>
    <View pointerEvents="box-none" style={[styles.canvas,{width:canvasWidth,height:canvasHeight,transform:[{translateX:transform.x},{translateY:transform.y},{scale:transform.scale}]}]}>
      {map.territories.map((territory,index)=>{const points=territory.points.map(point=>({x:point.x/map.width*canvasWidth,y:point.y/map.height*canvasHeight}));
        const xs=points.map(point=>point.x),ys=points.map(point=>point.y),left=Math.min(...xs),top=Math.min(...ys),width=Math.max(...xs)-left,height=Math.max(...ys)-top;
        const region=map.regions.find(value=>value.id===territory.regionId)!;
        return <React.Fragment key={`${territory.id}:shape`}>
          <View testID={`capture-shape-${territory.id}`} pointerEvents="none" style={[styles.regionWash,{left,top,width,height,backgroundColor:region.color,transform:[{rotate:`${index%2===0?-5:5}deg`}]}]}/>
          {points.map((point,pointIndex)=>{const next=points[(pointIndex+1)%points.length]!,distance=Math.hypot(next.x-point.x,next.y-point.y),angle=Math.atan2(next.y-point.y,next.x-point.x)*180/Math.PI;
            return <View key={`${territory.id}:edge:${pointIndex}`} pointerEvents="none" style={[styles.coastEdge,{left:point.x,top:point.y,width:distance,transform:[{rotate:`${angle}deg`}]}]}/>;})}
        </React.Fragment>;
      })}
      {map.territories.flatMap(territory=>territory.adjacent.filter(id=>territory.id<id).map(id=>{
        const other=map.territories.find(value=>value.id===id)!;const x1=territory.center.x/map.width*canvasWidth,y1=territory.center.y/map.height*canvasHeight,x2=other.center.x/map.width*canvasWidth,y2=other.center.y/map.height*canvasHeight;
        const distance=Math.hypot(x2-x1,y2-y1),angle=Math.atan2(y2-y1,x2-x1)*180/Math.PI;
        return <View key={`${territory.id}:${id}`} pointerEvents="none" style={[styles.route,{left:x1,top:y1,width:distance,transform:[{rotate:`${angle}deg`}]}]}/>;
      }))}
      {map.territories.map((definition,index)=>{const territory=territories[definition.id];if(!territory)return null;const seat=ownerIndex(territory.owner,players),neutral=seat<0;
        const isSelected=selected===definition.id,legal=legalTargets.includes(definition.id),size=Math.max(22,Math.min(36,canvasWidth/25));
        const left=definition.center.x/map.width*canvasWidth-size/2,top=definition.center.y/map.height*canvasHeight-size/2;
        return <Pressable key={definition.id} testID={`territory-${definition.id}`} accessibilityRole="button"
          accessibilityLabel={`${definition.name}, ${neutral?'neutral buffer':`seat ${seat+1}`}, ${territory.troops} troop${territory.troops===1?'':'s'}${legal?', legal target':''}`}
          accessibilityState={{selected:isSelected,disabled}} disabled={disabled} onPress={()=>{if(!moved.current)onTerritory(definition.id);}}
          style={({pressed})=>[styles.territory,{left,top,width:size,height:size,borderColor:isSelected?'#f6f0d8':legal?'#f0c86a':'#24302b',borderWidth:isSelected?4:legal?3:1,
            backgroundColor:neutral?'#89928d':seatColors[seat],transform:[{rotate:`${(index%3-1)*8}deg`}],opacity:pressed?0.74:1}]}>
          <View style={[styles.token,{borderRadius:seat%2===0?size/2:5,transform:seat%3===1?[{rotate:'45deg'}]:undefined}]}>
            <Copy allowFontScaling={false} style={[styles.tokenText,seat%3===1&&{transform:[{rotate:'-45deg'}]}]}>{neutral?'N':`${seatGlyphs[seat]}${seat+1}`}</Copy>
          </View>
          <Copy allowFontScaling={false} style={styles.troops}>{territory.troops}</Copy>
          <Copy allowFontScaling={false} numberOfLines={2} style={[styles.name,{width:72,left:(size-72)/2}]}>{definition.name}</Copy>
        </Pressable>;
      })}
    </View>
    <View style={styles.zoom} pointerEvents="box-none">
      <Pressable accessibilityRole="button" accessibilityLabel="Zoom in" onPress={()=>adjust(1.2)} style={styles.zoomButton}><Copy style={styles.zoomText}>+</Copy></Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel="Zoom out" onPress={()=>adjust(0.84)} style={styles.zoomButton}><Copy style={styles.zoomText}>−</Copy></Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel="Fit map" onPress={fit} style={styles.zoomButton}><Copy style={styles.fitText}>Fit</Copy></Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel="Reset map and selection" onPress={fit} style={styles.zoomButton}><Copy style={styles.fitText}>Reset</Copy></Pressable>
    </View>
  </View>;
}

const styles=StyleSheet.create({
  viewport:{flex:1,minHeight:0,width:'100%',overflow:'hidden',borderRadius:16,borderWidth:2,borderColor:'#24302b',backgroundColor:'#b8c7c2'},
  canvas:{position:'absolute',left:0,top:0},regionWash:{position:'absolute',borderRadius:5,opacity:0.62},coastEdge:{position:'absolute',height:2,backgroundColor:'#24302b',transformOrigin:'left center'},route:{position:'absolute',height:2,backgroundColor:'#50605a',transformOrigin:'left center'},
  territory:{position:'absolute',alignItems:'center',justifyContent:'center',borderRadius:7},token:{width:'82%',height:'82%',borderWidth:1,borderColor:'#f4edd9',alignItems:'center',justifyContent:'center'},
  tokenText:{fontSize:8,lineHeight:9,color:'#fff',fontWeight:'900'},troops:{position:'absolute',fontSize:11,lineHeight:13,color:'#fff',fontWeight:'900',textShadowColor:'#17201d',textShadowRadius:2},
  name:{position:'absolute',top:'100%',marginTop:1,paddingHorizontal:2,fontSize:8,lineHeight:9,textAlign:'center',fontWeight:'800',color:'#24302b',backgroundColor:'#e8dfc7dd'},
  zoom:{position:'absolute',right:6,top:6,gap:5},zoomButton:{minWidth:48,minHeight:48,paddingHorizontal:7,borderRadius:10,backgroundColor:'#e8dfc7f2',borderWidth:1,borderColor:'#24302b',alignItems:'center',justifyContent:'center'},
  zoomText:{fontSize:26,lineHeight:28,fontWeight:'800',color:'#24302b'},fitText:{fontSize:12,lineHeight:14,fontWeight:'900',color:'#24302b'},
});
