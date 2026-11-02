import {CaptureCapitalMarker} from './CaptureCapitalMarker';
import {captureCapitalStatus} from './capitalStatus';
import {CaptureArmyBadge} from './CaptureArmyBadge';
import {captureBadgeHitTarget} from './badgeHitTarget';
import {captureBadgeTargetLayout} from './badgeTargetLayout';
import {captureFullBadgeIds,captureClearNameIds} from './badgeDensity';
import {captureArmyBadgeMetrics} from './armyBadgePresentation';
import {captureMapViewport} from './mapViewport';
import {CAPTURE_MAP_STYLE_THEMES,captureStyledLand,type CaptureMapStyle} from './mapStyleTheme';
import {CaptureFortressIcon} from './CaptureFortressIcon';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, AppState, findNodeHandle, PanResponder, Platform, Pressable, StyleSheet, View, useWindowDimensions, type GestureResponderEvent } from 'react-native';
import Svg, { G, Path } from 'react-native-svg';
import { CAPTURE_UNCLAIMED_ACTOR, captureGeometryPath, captureTerritoryAtPoint, getCaptureMap, type CaptureMapId, type CaptureTerritoryDefinition, type CaptureTerritoryState } from '@little-game-hub/game-capture-globe';
import { Copy, styles as uiStyles } from '../../components/ui';
import { BoardGameDialog } from '../../components/board-games/BoardGameDialog';
import { CaptureInWindowDialog } from './CaptureInWindowDialog';
import { CaptureOverlayButton } from './CaptureOverlayButton';
import {captureLabelAnchor,captureTroopFiguresVisible,captureScreenStroke,captureAnchorOnScreen,captureFigurePlacement} from './mapPresentation';
import {CaptureCommanderIcon} from './CaptureCommanderIcon';
import { CaptureTroopFigures } from './CaptureTroopFigures';
import {captureTroopFigureLayout} from './troopFigures';
import { capturePlayerDarkColor, useCapturePlayerColor } from './CapturePlayerTheme';
import { frameMapBounds, mapFrameInteractionLimits, type MapCameraLimits, updateMapGesture, resizeMapTransform, zoomMapAt, MAX_MAP_SCALE, type GestureStart, type MapSize, type MapTransform, type TouchPoint } from './gestures';
import { deriveRegionPerimeters, deriveRegionView, regionPerimeterPath, type RegionView } from './regionView';

import { CAPTURE_SEAT_COLORS as seatColors } from './actionGuidance';
import { territoryPopupLayout, TERRITORY_ACTION_SIZE, TERRITORY_ACTION_LABELS as actionLabels, TERRITORY_ACTION_ICONS as actionIcons, type TerritoryPopupAction } from './territoryPopupLayout';
import { installWebMapGestures } from './webMapGestures';
import type {CaptureHistoryAggregates} from './history';
import {captureMovementRouteSegments,historyRoutePath,historyArrowPath,historyRouteDistance,historyRouteMidpoint,type CaptureHistorySelector} from './historyMapGeometry';
const LABEL_ZOOM=1.45;
const TOUCH_SIZE=48;
const NO_TARGETS:readonly string[]=[];
type MapWheelEvent={deltaY:number;deltaMode?:number;clientX?:number;clientY?:number;preventDefault:()=>void};
type WheelEventTarget={
  addEventListener:(type:'wheel',listener:(event:MapWheelEvent)=>void,options:{passive:false})=>void;
  removeEventListener:(type:'wheel',listener:(event:MapWheelEvent)=>void)=>void;
  getBoundingClientRect?:()=>{left:number;top:number};
};
export function installMapWheelZoom(node:WheelEventTarget,getViewport:()=>MapSize,update:(updater:(current:MapTransform)=>MapTransform)=>void,getContent:()=>MapSize=getViewport,getLimits:()=>MapCameraLimits=()=>({})):()=>void{
  const onWheel=(event:MapWheelEvent)=>{event.preventDefault();if(!event.deltaY)return;const viewport=getViewport(),rect=node.getBoundingClientRect?.(),factor=event.deltaMode===1?16:event.deltaMode===2?viewport.height:1;
    const anchor={x:rect&&event.clientX!==undefined?event.clientX-rect.left:viewport.width/2,y:rect&&event.clientY!==undefined?event.clientY-rect.top:viewport.height/2};
    update(current=>zoomMapAt(current,current.scale*Math.exp(-Math.max(-240,Math.min(240,event.deltaY*factor))*.002),anchor,viewport,getContent(),getLimits()));};
  node.addEventListener('wheel',onWheel,{passive:false});
  return()=>node.removeEventListener('wheel',onWheel);
}
// Child-local coordinates jump when a touch crosses a label or marker. Use one window frame.
function points(event:GestureResponderEvent,origin:{x:number;y:number}):TouchPoint[]{return event.nativeEvent.touches.map(touch=>({id:touch.identifier,x:touch.pageX-origin.x,y:touch.pageY-origin.y}));}
function ownerIndex(owner:string,players:readonly string[]):number{return players.indexOf(owner);}
const pathCache=new WeakMap<CaptureTerritoryDefinition,string>();
function territoryPath(definition:CaptureTerritoryDefinition):string{const known=pathCache.get(definition);if(known)return known;const path=captureGeometryPath(definition.displayGeometry ?? definition.geometry);pathCache.set(definition,path);return path;}
function blend(base:string,overlay:string,amount:number):string{const channel=(value:string,index:number)=>parseInt(value.slice(index,index+2),16),mix=(index:number)=>Math.round(channel(base,index)*(1-amount)+channel(overlay,index)*amount).toString(16).padStart(2,'0');return`#${mix(1)}${mix(3)}${mix(5)}`;}
function routePaths(left:CaptureTerritoryDefinition,right:CaptureTerritoryDefinition,width:number):string{
  const {x:x1,y:y1}=left.center,{x:x2,y:y2}=right.center;if(Math.abs(x2-x1)<=width/2)return`M${x1} ${y1}L${x2} ${y2}`;
  const leftPoint=x1<x2?left:right,rightPoint=x1<x2?right:left,wrappedRight=rightPoint.center.x-width,fraction=leftPoint.center.x/(leftPoint.center.x-wrappedRight),edgeY=leftPoint.center.y+(rightPoint.center.y-leftPoint.center.y)*fraction;
  return`M${leftPoint.center.x} ${leftPoint.center.y}L0 ${edgeY}M${width} ${edgeY}L${rightPoint.center.x} ${rightPoint.center.y}`;
}
function labelIds(definitions:readonly CaptureTerritoryDefinition[],scale:number,fitScale:number,selected:string|null,legalTargets:readonly string[],largeLabels=false):Set<string>{
  if(scale<LABEL_ZOOM&&!largeLabels)return new Set(selected?[selected]:[]);
  const byId=new Map(definitions.map(definition=>[definition.id,definition])),ordered:CaptureTerritoryDefinition[]=[],seen=new Set<string>();
  for(const id of [selected,...legalTargets,...definitions.map(definition=>definition.id)])if(id&&!seen.has(id)&&byId.has(id)){seen.add(id);ordered.push(byId.get(id)!);}
  const shown:CaptureTerritoryDefinition[]=[];
  for(const definition of ordered){const isSelected=definition.id===selected,collides=shown.some(other=>Math.abs(captureLabelAnchor(other).x-captureLabelAnchor(definition).x)*fitScale*scale<(largeLabels?116:96)&&Math.abs(captureLabelAnchor(other).y-captureLabelAnchor(definition).y)*fitScale*scale<(largeLabels?42:30));
    if(isSelected||!collides)shown.push(definition);}
  return new Set(shown.map(definition=>definition.id));
}

function controllerLabel(region:RegionView,players:readonly string[],viewerActorId:string|null):string{
  if(region.controllerActorId===null)return'Mixed control';
  if(region.controllerActorId===viewerActorId)return'Complete · You';
  const index=players.indexOf(region.controllerActorId);
  return index>=0?`Complete · Player ${index+1}`:'Mixed control';
}

function ownershipLabel(region:RegionView,players:readonly string[],viewerActorId:string|null,territories:Readonly<Record<string,CaptureTerritoryState>>):string{
  if(viewerActorId!==null)return`You ${region.viewerOwned}/${region.total}`;
  const counts=region.ownership.filter(item=>item.count>0).map(item=>`P${players.indexOf(item.actorId)+1} ${item.count}`);
  const unclaimed=region.territoryIds.filter(id=>territories[id]?.owner===CAPTURE_UNCLAIMED_ACTOR).length;
  if(unclaimed>0)counts.push(`Unclaimed ${unclaimed}`);
  if(region.otherOwned>unclaimed)counts.push(`Neutral ${region.otherOwned-unclaimed}`);
  return counts.length?counts.join(' · '):'No controller owns territory';
}

export interface CaptureMapCameraRequest {readonly key:string;readonly territoryIds:readonly string[];readonly fitToVisibleArea?:boolean}

export function GlobeMap({mapStyle='classic',mapId,territories,players,capitals,viewerActorId=null,selected,legalTargets=NO_TARGETS,actionSourceTerritoryId=null,troopPreviews={},disabled=false,controlsDisabled=false,compact=false,immersive=false,inWindowControls=false,controlsOpen:controlledControlsOpen,controlsTriggerRef,cameraRequest,cameraBottomInset,cameraRightInset,cameraBlocked=disabled,onManualCameraChange,statusOverlay,history,onHistoryDetails,territoryActions=[],actionTerritoryId=null,onTerritoryAction,onTerritory,onResetSelection,onControlsOpenChange,testID='capture-map'}:{
  mapStyle?:CaptureMapStyle;capitals?:Readonly<Record<string,string>>;mapId:CaptureMapId;territories:Readonly<Record<string,CaptureTerritoryState>>;players:readonly string[];selected:string|null;legalTargets?:readonly string[];disabled?:boolean;controlsDisabled?:boolean;compact?:boolean;immersive?:boolean;
  actionSourceTerritoryId?:string|null;troopPreviews?:Readonly<Record<string,number>>;
  history?:CaptureHistoryAggregates|null;onHistoryDetails?:(selector:CaptureHistorySelector)=>void;
  territoryActions?:readonly TerritoryPopupAction[];actionTerritoryId?:string|null;onTerritoryAction?:(action:TerritoryPopupAction)=>void;
  viewerActorId?:string|null;inWindowControls?:boolean;controlsOpen?:boolean;controlsTriggerRef?:React.Ref<View>;cameraRequest?:CaptureMapCameraRequest|null;cameraBottomInset?:number;cameraRightInset?:number;cameraBlocked?:boolean;onManualCameraChange?:()=>void;statusOverlay?:React.ReactNode;onTerritory:(id:string)=>void;onResetSelection?:()=>void;onControlsOpenChange?:(open:boolean,restoreFocus?:boolean)=>void;testID?:string;
}){
  const [popupTerritory,setPopupTerritory]=useState<string|null>(null);
  const freshActionTap=useRef(false);
  const popupLive=useRef({territoryActions,actionTerritoryId,onTerritoryAction,disabled,controlsDisabled,popupTerritory,controlsOpen:false});popupLive.current={territoryActions,actionTerritoryId,onTerritoryAction,disabled,controlsDisabled,popupTerritory,controlsOpen:false};
  const dismissPopup=()=>{freshActionTap.current=false;popupLive.current.popupTerritory=null;setPopupTerritory(null);};
  const tapTerritory=(id:string)=>{
    if(history&&controlsDisabled)return;
    // Re-tapping the active territory is a deselection, never a fresh action shortcut.
    // Give this precedence over history inspection so a highlighted source cannot trap selection.
    if(id===selected){dismissPopup();onTerritory(id);return;}
    if(history&&onHistoryDetails&&historyTerritoryIds.has(id)){dismissPopup();onHistoryDetails({territoryId:id});return;}
    freshActionTap.current=true;setPopupTerritory(id);onTerritory(id);
  };
  const map=getCaptureMap(mapId);
  const visual=CAPTURE_MAP_STYLE_THEMES[mapStyle];
  // Authored geometry is immutable; camera translation must not rebuild these indexes/paths.
  const territoryById=useMemo(()=>new Map(map.territories.map(territory=>[territory.id,territory])),[map]);
  const authoredRegionById=useMemo(()=>new Map(map.regions.map(region=>[region.id,region])),[map]);
  const routeDefinitions=useMemo(()=>map.routes.map(([leftId,rightId])=>{
    const key=[leftId,rightId].sort().join(':');
    return {leftId,rightId,key,path:map.routeGeometry?.[key]?.map(segment=>segment.map((point,index)=>`${index?'L':'M'}${point.x} ${point.y}`).join('')).join('')??routePaths(territoryById.get(leftId)!,territoryById.get(rightId)!,map.width)};
  }),[map,territoryById]);
  const historyTerritoryIds=useMemo(()=>new Set(history?[...history.deployments,...history.attacks,...history.captures,...history.fortifications].flatMap(item=>[item.territoryId,item.from,item.to].filter((id):id is string=>id!==undefined)):[]),[history]);
  const [viewport,setViewport]=useState({width:1,height:1}),[transform,setTransform]=useState({scale:1,x:0,y:0});
  const [showTroopFigures,setShowTroopFigures]=useState(false);
  useEffect(()=>{setShowTroopFigures(current=>captureTroopFiguresVisible(transform.scale,current));},[transform.scale]);
  const [viewMode,setViewMode]=useState<'owners'|'regions'>('regions'),[selectedRegionId,setSelectedRegionId]=useState<string|null>(null),[largeLabels,setLargeLabels]=useState(false),[localControlsOpen,setControlsOpen]=useState(false);
  const {fontScale,width:windowWidth}=useWindowDimensions(),readableLabels=largeLabels||fontScale>1.2;
  const [mapDialog,setMapDialog]=useState<'controls'|'regions'>('controls');
  const collapsed=compact||immersive,controlsOpen=controlledControlsOpen??localControlsOpen,inlineOpen=inWindowControls&&controlsOpen;
  const mapBlocked=disabled||controlsOpen;popupLive.current.controlsOpen=controlsOpen;
  const cueSource=!history&&!controlsOpen&&actionSourceTerritoryId&&territories[actionSourceTerritoryId]?.owner===viewerActorId?actionSourceTerritoryId:null;
  const cueTargets=cueSource?legalTargets:[];
  const previews=!history&&!controlsOpen?troopPreviews:{};
  // A remote opponent's turn/territory must never recolor this player's controls.
  const themedPlayerColor=useCapturePlayerColor(),viewerIndex=viewerActorId===null?-1:players.indexOf(viewerActorId),playerColor=themedPlayerColor??(viewerIndex<0?'#112b2b':seatColors[viewerIndex]??'#112b2b');
  const playerButton={backgroundColor:capturePlayerDarkColor(playerColor)},playerButtonText={color:'#fffdf0'};
  const controlsObserver=useRef(onControlsOpenChange);controlsObserver.current=onControlsOpenChange;
  const priorDisabled=useRef(disabled);
  const controlsNode=useRef<View|null>(null),regionsNode=useRef<View|null>(null),activeTrigger=useRef<View|null>(null),restoreLocalFocus=useRef(false);
  const setActiveTrigger=(node:View|null)=>{activeTrigger.current=node;if(typeof controlsTriggerRef==='function')controlsTriggerRef(node);else if(controlsTriggerRef)controlsTriggerRef.current=node;};
  const controlsRef=(node:View|null)=>{controlsNode.current=node;if(node&&!activeTrigger.current)setActiveTrigger(node);};
  // Notify synchronously: Android may transfer focus before the Modal render commits.
  const changeControlsOpen=(open:boolean,restoreFocus=false)=>{controlsObserver.current?.(open,restoreFocus);setControlsOpen(open);};
  const viewportNode=useRef<View|null>(null),viewportRef=useRef(viewport),transformRef=useRef(transform);viewportRef.current=viewport;transformRef.current=transform;const gesture=useRef<GestureStart|null>(null),moved=useRef(false);
  const origin=useRef({x:0,y:0});
  const contentFor=(size:MapSize)=>{const fit=Math.min(size.width/map.width,size.height/map.height);return{width:map.width*fit,height:map.height*fit};};
  const contentRef=useRef(contentFor(viewport));contentRef.current=contentFor(viewport);
  const cameraLimits=useRef<MapCameraLimits>({});
  const commitTransform=(next:MapTransform)=>{transformRef.current=next;setTransform(next);};
  const lastCameraKey=useRef<string|null>(null),cameraRequestRef=useRef(cameraRequest),manualCameraObserver=useRef(onManualCameraChange);
  cameraRequestRef.current=cameraRequest;manualCameraObserver.current=onManualCameraChange;
  const manualCamera=()=>{dismissPopup();if(cameraRequestRef.current)lastCameraKey.current=cameraRequestRef.current.key;manualCameraObserver.current?.();};
  const commitManualTransform=(next:MapTransform)=>{manualCamera();commitTransform(next);};
  const regionViews=useMemo(()=>deriveRegionView(map,territories,players,viewerActorId),[map,territories,players,viewerActorId]);
  const regionById=useMemo(()=>new Map(regionViews.map(region=>[region.id,region])),[regionViews]);
  const perimeterPaths=useMemo(()=>{const segments=deriveRegionPerimeters(map);return new Map(map.regions.map(region=>[region.id,regionPerimeterPath(segments[region.id]??[])]));},[map]);
  useEffect(()=>{
    if(Platform.OS!=='web')return;
    const node=viewportNode.current as unknown as WheelEventTarget|null;if(!node?.addEventListener)return;
    const stopWheel=installMapWheelZoom(node,()=>viewportRef.current,updater=>commitManualTransform(updater(transformRef.current)),()=>contentRef.current,()=>cameraLimits.current);
    const stopPointers=installWebMapGestures(node as unknown as HTMLElement,()=>viewportRef.current,()=>contentRef.current,()=>transformRef.current,commitManualTransform,()=>cameraLimits.current);
    return()=>{stopWheel();stopPointers();};
  },[]);
  useEffect(()=>{cameraLimits.current={};lastCameraKey.current=null;commitTransform({scale:1,x:0,y:0});setSelectedRegionId(null);changeControlsOpen(false);},[mapId]);
  useEffect(()=>{changeControlsOpen(false);},[collapsed]);
  useEffect(()=>{if(disabled&&!priorDisabled.current)changeControlsOpen(false);priorDisabled.current=disabled;},[disabled]);
  useEffect(()=>{if(disabled||controlsDisabled||controlsOpen||popupTerritory!==actionTerritoryId||!territoryActions.length)dismissPopup();},[disabled,controlsDisabled,controlsOpen,actionTerritoryId,territoryActions.join(','),popupTerritory]);
  // Only a fresh territory tap can shortcut a single action. Wait for the parent
  // to supply current legal actions; selection itself never commits a move.
  useEffect(()=>{
    if(!freshActionTap.current||!popupTerritory||popupLive.current.popupTerritory!==popupTerritory)return;
    freshActionTap.current=false;
    if(history||disabled||controlsDisabled||controlsOpen||popupTerritory!==actionTerritoryId||territoryActions.length!==1)return;
    const action=territoryActions[0];
    if(action!=='deploy'&&action!=='attack')return;
    dismissPopup();onTerritoryAction?.(action);
  },[popupTerritory,actionTerritoryId,territoryActions.join(','),disabled,controlsDisabled,controlsOpen,history,onTerritoryAction]);
  useEffect(()=>{if(history)dismissPopup();},[!!history]);
  useEffect(()=>{if(controlsDisabled)changeControlsOpen(false);},[controlsDisabled]);
  useEffect(()=>{
    if(!cameraRequest||lastCameraKey.current===cameraRequest.key||viewport.width<=1||viewport.height<=1||controlsOpen||cameraBlocked||(controlsDisabled&&!cameraRequest.fitToVisibleArea))return;
    lastCameraKey.current=cameraRequest.key;
    const ids=new Set(cameraRequest.territoryIds),points=map.territories.filter(territory=>ids.has(territory.id)).flatMap(territory=>territory.geometry.flatMap(polygon=>polygon.outer));
    if(!points.length)return;
    const framed=frameMapBounds({minX:Math.min(...points.map(point=>point.x)),minY:Math.min(...points.map(point=>point.y)),maxX:Math.max(...points.map(point=>point.x)),maxY:Math.max(...points.map(point=>point.y))},viewport,map,{bottomInset:cameraBottomInset,rightInset:cameraRightInset,fitToVisibleArea:cameraRequest.fitToVisibleArea});
    cameraLimits.current=cameraRequest.fitToVisibleArea?mapFrameInteractionLimits(framed,viewport,contentRef.current):{};
    commitTransform(framed);
  },[cameraRequest?.key,cameraBottomInset,cameraRightInset,mapId,viewport.width,viewport.height,controlsOpen,cameraBlocked,controlsDisabled]);
  useEffect(()=>{
    if(controlsOpen||!restoreLocalFocus.current)return;restoreLocalFocus.current=false;
    const trigger=activeTrigger.current;if(!trigger||AppState.currentState!=='active')return;
    if(Platform.OS==='web')(trigger as unknown as {focus?:()=>void}).focus?.();
    else if(!controlsObserver.current){const node=findNodeHandle(trigger);if(node!==null)AccessibilityInfo.setAccessibilityFocus(node);}
  },[controlsOpen]);
  useEffect(()=>()=>{controlsObserver.current?.(false);},[]);
  const responder=useMemo(()=>PanResponder.create({
    // Capture observes the next contact even when a child Pressable wins the responder.
    onStartShouldSetPanResponderCapture:event=>{if(!gesture.current&&(event?.nativeEvent?.touches?.length??0)===1)moved.current=false;return false;},
    onStartShouldSetPanResponder:event=>(event?.nativeEvent?.touches?.length??0)>=2,
    onMoveShouldSetPanResponder:(event,state)=>(event?.nativeEvent?.touches?.length??0)>=2||Math.max(Math.abs(state.dx),Math.abs(state.dy))>7,
    onPanResponderGrant:event=>{manualCamera();gesture.current={transform:transformRef.current,points:points(event,origin.current)};moved.current=true;},
    onPanResponderMove:event=>{const nextPoints=points(event,origin.current);if(!gesture.current||gesture.current.points.length!==nextPoints.length||gesture.current.points.some(point=>!nextPoints.some(next=>next.id===point.id)))gesture.current={transform:transformRef.current,points:nextPoints};
      commitTransform(updateMapGesture(gesture.current,nextPoints,viewport,contentRef.current,cameraLimits.current));},
    onPanResponderRelease:()=>{gesture.current=null;},
    onPanResponderTerminate:()=>{gesture.current=null;},
    onPanResponderTerminationRequest:()=>false,
  }),[viewport.width,viewport.height]).panHandlers;
  const adjust=(factor:number)=>commitManualTransform(zoomMapAt(transformRef.current,transformRef.current.scale*factor,{x:viewport.width/2,y:viewport.height/2},viewport,contentRef.current,cameraLimits.current));
  const fit=()=>{cameraLimits.current={};commitManualTransform({scale:1,x:0,y:0});};
  const reset=()=>{fit();setSelectedRegionId(null);onResetSelection?.();};
  const canvasWidth=viewport.width,canvasHeight=viewport.height,fitScale=Math.min(canvasWidth/map.width,canvasHeight/map.height),mapWidth=map.width*fitScale,mapHeight=map.height*fitScale,mapLeft=(canvasWidth-mapWidth)/2,mapTop=(canvasHeight-mapHeight)/2;
  const projection=captureMapViewport(viewport,map,transform);
  const candidateLabels=useMemo(()=>labelIds(map.territories,transform.scale,fitScale,selected,legalTargets,largeLabels),[map,transform.scale,fitScale,selected,legalTargets,largeLabels]),hitSize=TOUCH_SIZE,markerSize=readableLabels?34:24,labelWidth=largeLabels?116:96;
  const selectedDefinition=territoryById.get(selected??''),outlineUnit=captureScreenStroke(1,fitScale,transform.scale);
  const badgeItems=useMemo(()=>map.territories.map(definition=>{
    const state=territories[definition.id],seat=players.indexOf(state?.owner??''),ownerLabel=state?.owner===CAPTURE_UNCLAIMED_ACTOR?'?':seat<0?'N':`P${seat+1}`;
    const compact=captureArmyBadgeMetrics(markerSize,ownerLabel,state?.troops??0,mapStyle,true),capital=captureCapitalStatus(capitals,players,definition.id,state?.owner??''),full=captureArmyBadgeMetrics(markerSize,ownerLabel,state?.troops??0,mapStyle),flagSide=capital?Math.max(0,20-Math.min(compact.width,full.width)/2):0;
    return {id:definition.id,definition,compact,full,reserved:{left:Math.max(state?.commander?32:0,flagSide),right:Math.max(state?.fortress!==undefined?28:0,flagSide),top:Math.max(capital?(capital.occupied?44:36):0,state?.commander?7:state?.fortress!==undefined?5:0),bottom:state?.commander?7:state?.fortress!==undefined?5:0}};
  }),[map,territories,players,capitals,markerSize,mapStyle]);
  const previousBadges=useRef<{map:typeof map;readable:boolean;ids:ReadonlySet<string>}>({map,readable:readableLabels,ids:new Set()});
  const fullBadges=useMemo(()=>readableLabels?new Set(map.territories.map(t=>t.id)):captureFullBadgeIds(badgeItems,fitScale*transform.scale,transform.scale,previousBadges.current.map===map&&previousBadges.current.readable===readableLabels?previousBadges.current.ids:new Set()),[badgeItems,map,readableLabels,fitScale,transform.scale]);
  useEffect(()=>{previousBadges.current={map,readable:readableLabels,ids:fullBadges};},[map,readableLabels,fullBadges]);
  const badgeMetricsById=useMemo(()=>new Map(badgeItems.map(item=>[item.id,fullBadges.has(item.id)?item.full:item.compact])),[badgeItems,fullBadges]);
  const visibleLabels=useMemo(()=>captureClearNameIds(badgeItems,fitScale*transform.scale,candidateLabels,labelWidth,fullBadges,selected),[badgeItems,fitScale,transform.scale,candidateLabels,labelWidth,fullBadges,selected]);
  const figurePlacements=useMemo(()=>new Map(showTroopFigures?map.territories.flatMap(definition=>{const count=territories[definition.id]?.troops??0;if(count<1)return[];const owner=territories[definition.id]?.owner,badge=badgeMetricsById.get(definition.id)!,markerPixels=Math.max(badge.width,badge.height),capital=captureCapitalStatus(capitals,players,definition.id,owner??''),capitalHeight=capital?.occupied?38:30;const reserved=[...(capital?[{x:-36,y:-badge.height/2-capitalHeight-3,width:72,height:capitalHeight+6}]:[]),...(territories[definition.id]?.commander?[{x:-badge.width/2-32,y:-16,width:32,height:32}]:[]),...(territories[definition.id]?.fortress!==undefined?[{x:badge.width/2,y:-14,width:30,height:28}]:[])];const placement=captureFigurePlacement(definition,fitScale*transform.scale,markerPixels,size=>captureTroopFigureLayout(count,size),reserved);return placement?[[definition.id,placement] as const]:[];}):[]),[showTroopFigures,map,territories,players,capitals,badgeMetricsById,fitScale,transform.scale]);
  const definitions=useMemo(()=>{const markerPriority=(id:string)=>id===selected?2:legalTargets.includes(id)?1:0;return [...map.territories].sort((left,right)=>markerPriority(left.id)-markerPriority(right.id));},[map,selected,legalTargets]);
  const badgeHits=useMemo(()=>map.territories.map(definition=>({id:definition.id,...projection.toScreen(captureLabelAnchor(definition)),...badgeMetricsById.get(definition.id)!,target:captureBadgeTargetLayout(projection.toScreen(captureLabelAnchor(definition)),viewport)})),[map,projection.x,projection.y,projection.scale,badgeMetricsById,viewport.width,viewport.height]);
  const resolveMapTap=(point:{x:number;y:number})=>captureBadgeHitTarget(point,badgeHits,captureTerritoryAtPoint(map,projection.toMap(point))?.id??null);
  const popupDefinition=popupTerritory===actionTerritoryId?territoryById.get(popupTerritory??''):undefined;
  const popupPositions=popupDefinition&&!(territoryActions.length===1&&(territoryActions[0]==='deploy'||territoryActions[0]==='attack'))&&!mapBlocked&&!controlsDisabled&&onTerritoryAction?territoryPopupLayout({x:viewport.width/2+transform.x+(mapLeft+captureLabelAnchor(popupDefinition).x*fitScale-viewport.width/2)*transform.scale,y:viewport.height/2+transform.y+(mapTop+captureLabelAnchor(popupDefinition).y*fitScale-viewport.height/2)*transform.scale},viewport,territoryActions.length):null;
  const historyColor=(actorId:string)=>seatColors[players.indexOf(actorId)]??'#fff2af';
  const historyRoutes=useMemo(()=>history?[...history.attacks.map(route=>({...route,type:'battle.rolled'})),...history.fortifications.map(route=>({...route,type:'fortified'}))].flatMap(route=>{
    const from=territoryById.get(route.from??''),to=territoryById.get(route.to??'');if(!from||!to)return[];
    const segments=captureMovementRouteSegments(map,from,to);return[{...route,segments,path:historyRoutePath(segments),midpoint:historyRouteMidpoint(segments)}];
  }):[],[history,map,territoryById]);
  const openHistoryRoute=(route:typeof historyRoutes[number])=>{if(mapBlocked||controlsDisabled||moved.current)return;dismissPopup();onHistoryDetails?.({from:route.from,to:route.to,actorId:route.actorId,type:route.type});};
  const deploymentTotals=useMemo(()=>{const totals=new Map<string,number>();history?.deployments.forEach(item=>{if(item.territoryId)totals.set(item.territoryId,(totals.get(item.territoryId)??0)+item.troops);});return totals;},[history]);
  const controls=<>
    <View accessibilityRole="toolbar" accessibilityLabel="Map color view" testID="map-view-toggle" style={[styles.viewToggle,inlineOpen&&{alignSelf:'stretch'}]}>
      <Pressable accessibilityRole="button" accessibilityLabel="Owners view" accessibilityState={{selected:viewMode==='owners'}} onPress={()=>{dismissPopup();setViewMode('owners');setSelectedRegionId(null);}} style={[styles.viewChoice,inlineOpen&&styles.inlineViewChoice,playerButton,viewMode==='owners'&&styles.viewChoiceSelected]}><Copy style={[styles.viewChoiceText,playerButtonText]}>OWNERS</Copy></Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel="Regions view" accessibilityState={{selected:viewMode==='regions'}} onPress={()=>{dismissPopup();setViewMode('regions');}} style={[styles.viewChoice,inlineOpen&&styles.inlineViewChoice,playerButton,viewMode==='regions'&&styles.viewChoiceSelected]}><Copy style={[styles.viewChoiceText,playerButtonText]}>REGIONS</Copy></Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel="Larger map labels" accessibilityHint="Enlarge player, troop and territory labels. P means player; N means neutral; ? means unclaimed." accessibilityState={{selected:largeLabels}} onPress={()=>{dismissPopup();setLargeLabels(value=>!value);}} style={[styles.labelChoice,playerButton,largeLabels&&styles.viewChoiceSelected]}><Copy style={[styles.viewChoiceText,{fontSize:17,lineHeight:22},playerButtonText]}>Aa</Copy></Pressable>
    </View>
    {viewMode==='regions'&&<Pressable ref={regionsNode} accessibilityRole="button" accessibilityLabel="Regions" disabled={controlsDisabled} onPress={()=>{if(controlsDisabled)return;setActiveTrigger(controlsOpen?controlsNode.current:regionsNode.current);setMapDialog('regions');changeControlsOpen(true);}} style={[uiStyles.button,uiStyles.secondary,playerButton]}><Copy style={[uiStyles.buttonText,playerButtonText]}>Regions</Copy></Pressable>}
    <View testID="map-command-rail" style={[styles.commandRail,inlineOpen&&{paddingLeft:0,justifyContent:'space-between',gap:0}]}>
      {!inlineOpen&&<View style={styles.readout}><Copy numberOfLines={1} style={styles.readoutTitle}>{map.name.toUpperCase()}</Copy><Copy style={styles.readoutScale}>{transform.scale.toFixed(1)}× · Drag / pinch</Copy></View>}
      <Pressable accessibilityRole="button" accessibilityLabel="Zoom in" accessibilityState={{disabled:transform.scale>=MAX_MAP_SCALE}} disabled={transform.scale>=MAX_MAP_SCALE} onPress={()=>adjust(1.2)} style={[styles.commandButton,playerButton]}><Copy style={[styles.zoomText,playerButtonText]}>+</Copy></Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel="Zoom out" accessibilityState={{disabled:transform.scale<=(cameraLimits.current.minimumScale??1)}} disabled={transform.scale<=(cameraLimits.current.minimumScale??1)} onPress={()=>adjust(0.84)} style={[styles.commandButton,playerButton]}><Copy style={[styles.zoomText,playerButtonText]}>−</Copy></Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel="Fit map" onPress={fit} style={[styles.commandButton,playerButton]}><Copy style={[styles.commandText,playerButtonText]}>FIT</Copy></Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel="Reset map and selection" onPress={reset} style={[styles.commandButton,playerButton]}><Copy style={[styles.commandText,playerButtonText]}>RESET</Copy></Pressable>
    </View>
  </>;
  const troopLegend=<View testID="capture-troop-figure-legend" style={{padding:8,gap:4}}><Copy style={{color:'#243b44',fontSize:12}}>Zoom in for army pieces: soldier = 1, cavalry = 5, cannon = 10. Small islands show pieces when there is enough room. A × badge groups identical pieces; the number remains the exact total.</Copy>{capitals&&Object.keys(capitals).length>0&&<Copy style={{color:'#243b44',fontSize:12}}>The upright capital flag keeps its original owner’s color. A second crossed flag shows occupation and the current holder’s color. Select the territory to see both owners.</Copy>}</View>;
  const regionLegend=<View testID="region-legend" accessibilityLabel="Region breakdown" style={styles.regionLegend}>
      <Copy>Tap a region to highlight it on the map. Tap it again to show all regions.</Copy>
      {regionViews.map(region=>{const selectedRegion=selectedRegionId===region.id,ownership=ownershipLabel(region,players,viewerActorId,territories),controller=controllerLabel(region,players,viewerActorId);return <Pressable key={region.id} testID={`region-legend-${region.id}`} accessibilityRole="button" accessibilityState={{selected:selectedRegion}} accessibilityLabel={`${region.name}, +${region.bonus} troops per turn, ${ownership}, ${controller}`} onPress={()=>setSelectedRegionId(current=>current===region.id?null:region.id)} style={[styles.regionCard,playerButton,{borderColor:region.color},selectedRegion&&styles.regionCardSelected]}>
        <View style={[styles.regionSwatch,{backgroundColor:region.color}]}/><View style={styles.regionCardCopy}><Copy style={styles.regionName}>{region.name}</Copy><Copy numberOfLines={1} style={styles.regionBonus}>+{region.bonus} troops/turn</Copy><Copy style={styles.regionOwnership}>{ownership} · {controller}</Copy></View>
      </Pressable>;})}
    </View>;

  const openControls=()=>{if(controlsDisabled)return;setActiveTrigger(controlsNode.current);setMapDialog('controls');changeControlsOpen(true);};
  const openRegions=()=>{if(controlsDisabled)return;setActiveTrigger(regionsNode.current??controlsNode.current);setViewMode('regions');setMapDialog('regions');changeControlsOpen(true);};
  const closeMapDialog=()=>{restoreLocalFocus.current=true;changeControlsOpen(false,true);};
  return <View testID={`${testID}-shell`} style={[styles.shell,immersive&&styles.immersiveShell]}>
    <View testID={`${testID}-content`} pointerEvents={controlsOpen?'none':'auto'} accessibilityElementsHidden={controlsOpen} importantForAccessibility={controlsOpen?'no-hide-descendants':'auto'} style={{flex:1,minHeight:0,gap:5}}>
    <View ref={viewportNode} testID={testID} onLayout={({nativeEvent:{layout}})=>{dismissPopup();const next={width:Math.max(1,layout.width),height:Math.max(1,layout.height)};const previousContent=contentRef.current;setViewport(next);viewportRef.current=next;contentRef.current=contentFor(next);commitTransform(resizeMapTransform(transformRef.current,next,previousContent,contentRef.current,cameraLimits.current));// Native touch page coordinates are relative to the React root, not the window.
      // Mixing them with measureInWindow shifts tiny-island taps by status/nav insets.
      if(Platform.OS==='web')viewportNode.current?.measureInWindow((x,y)=>{origin.current={x,y};});
      else viewportNode.current?.measure((_x,_y,_width,_height,pageX,pageY)=>{origin.current={x:pageX,y:pageY};});}}
      {...(Platform.OS==='web'?{}:responder)} style={[styles.viewport,{backgroundColor:visual.water},immersive&&styles.immersiveViewport,Platform.OS==='web'?({touchAction:'none'} as never):undefined]} accessibilityLabel={`${map.name} map. Pinch or use zoom controls, drag to pan, and tap a territory.`}>
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>{[1,2,3,4,5,6,7].map(index=><View key={`v-${index}`} style={[styles.gridVertical,{left:viewport.width*index/8,backgroundColor:visual.grid}]}/>)}{[1,2,3,4].map(index=><View key={`h-${index}`} style={[styles.gridHorizontal,{top:viewport.height*index/5,backgroundColor:visual.grid}]}/>)}</View>
      <Pressable testID="capture-map-empty-space" accessible={false} onPress={()=>dismissPopup()} style={StyleSheet.absoluteFill}/>
      <View testID="capture-map-canvas" pointerEvents="box-none" style={[styles.canvas,{width:canvasWidth,height:canvasHeight}]}>
        <View testID="capture-map-geography" pointerEvents="none" style={[styles.plotFrame,{left:projection.x,top:projection.y,width:map.width*projection.scale,height:map.height*projection.scale}]}/>
        <Svg testID="capture-map-vectors" pointerEvents="none" width={canvasWidth} height={canvasHeight} viewBox={`0 0 ${canvasWidth} ${canvasHeight}`} preserveAspectRatio="none" style={styles.vectorMap}>
          <G testID="capture-map-camera" transform={[projection.scale,0,0,projection.scale,projection.x,projection.y]}>
          {mapStyle!=='classic'&&[8,4].map((width,index)=><React.Fragment key={`coast-layer-${index}`}>{map.territories.map(territory=><Path key={territory.id} testID={`capture-coast-${index}-${territory.id}`} d={territoryPath(territory)} fill="none" stroke={index===0?visual.coastOuter:visual.coastInner} strokeWidth={width*outlineUnit} strokeLinejoin="round"/>)}</React.Fragment>)}
          {map.territories.map(territory=>{const region=regionById.get(territory.regionId)!,territoryState=territories[territory.id],seat=territoryState?ownerIndex(territoryState.owner,players):-1,owner=seat<0?'#68736c':seatColors[seat]!,regionSelected=selectedRegionId===territory.regionId;
            const ownerFill=captureStyledLand(blend(authoredRegionById.get(territory.regionId)!.color,owner,seat<0?.2:.42),mapStyle),styledRegion=captureStyledLand(region.color,mapStyle),regionFill=selectedRegionId&& !regionSelected?blend(styledRegion,visual.water,.68):regionSelected?blend(styledRegion,'#ffffff',.08):styledRegion;
            const cueDimmed=!!cueSource&&territory.id!==cueSource&&!cueTargets.includes(territory.id);
            return <Path key={`${territory.id}:shape`} testID={`capture-shape-${territory.id}`} d={territoryPath(territory)} fill={territory.id===selected?blend(viewMode==='regions'?regionFill:ownerFill,'#ffffff',.22):viewMode==='regions'?regionFill:ownerFill} opacity={cueDimmed?.3:1} fillRule="evenodd" clipRule="evenodd" stroke={visual.edge} strokeOpacity={viewMode==='regions'?.85:1} strokeWidth={(viewMode==='regions'?.75:1.15)*outlineUnit}/>;})}
          {routeDefinitions.map(({leftId,rightId,key,path})=><Path key={`${leftId}:${rightId}`} testID={`capture-route-${key}`} d={path} fill="none" stroke={visual.route} strokeWidth={1.5*outlineUnit} strokeDasharray={`${5*outlineUnit} ${4*outlineUnit}`}/>)}
          {viewMode==='regions'&&regionViews.map(region=><Path key={`${region.id}:perimeter`} testID={`region-perimeter-${region.id}`} d={perimeterPaths.get(region.id)??''} fill="none" stroke={selectedRegionId===region.id?visual.selected:visual.regionEdge} strokeOpacity={selectedRegionId!==null&&selectedRegionId!==region.id ? 0.42 : 1} strokeWidth={(selectedRegionId===region.id?3.4:2.15)*outlineUnit} strokeLinecap="round" strokeLinejoin="round"/>)}
          {map.territories.filter(territory=>legalTargets.includes(territory.id)&&territory.id!==selected).map(territory=><React.Fragment key={`${territory.id}:target`}>
            <Path testID={`capture-target-edge-${territory.id}`} d={territoryPath(territory)} fill="none" stroke="#102322" strokeWidth={5*outlineUnit} strokeLinecap="round" strokeLinejoin="round"/>
            <Path testID={`capture-target-outline-${territory.id}`} d={territoryPath(territory)} fill="none" stroke="#ffd666" strokeWidth={2.5*outlineUnit} strokeDasharray={`${6*outlineUnit} ${4*outlineUnit}`} strokeLinecap="round" strokeLinejoin="round"/>
          </React.Fragment>)}
          {/* Action targets are shown by geography highlights/outlines, not route arrows. */}
          {history?.captures.map(capture=>{const territory=territoryById.get(capture.to??capture.territoryId??'');return territory?<React.Fragment key={`history-capture:${capture.key}`}><Path testID={`history-capture-edge-${territory.id}`} d={territoryPath(territory)} fill="none" stroke="#102322" strokeWidth={5*outlineUnit}/><Path testID={`history-capture-${territory.id}`} d={territoryPath(territory)} fill="none" stroke={historyColor(capture.actorId)} strokeWidth={2.5*outlineUnit} strokeDasharray={`${2*outlineUnit} ${2*outlineUnit}`}/></React.Fragment>:null;})}
          {historyRoutes.map(route=><React.Fragment key={`history-route:${route.type}:${route.key}`}>
            <Path d={route.path} fill="none" stroke="#102322" strokeOpacity={.7} strokeWidth={4*outlineUnit}/>
            <Path testID={`history-route-${route.type}-${route.key}`} d={route.path} fill="none" stroke={historyColor(route.actorId)} strokeWidth={1.8*outlineUnit} strokeDasharray={route.type==='fortified'?`${5*outlineUnit} ${4*outlineUnit}`:undefined}/>
            <Path testID={`history-arrow-${route.type}-${route.key}`} d={historyArrowPath(route.segments,7*outlineUnit)} fill="none" stroke={historyColor(route.actorId)} strokeWidth={2*outlineUnit} strokeLinecap="round" strokeLinejoin="round"/>
          </React.Fragment>)}
          {selectedDefinition&&<>
            <Path testID="capture-selected-edge" d={territoryPath(selectedDefinition)} fill="none" stroke="#071b1b" strokeWidth={7*outlineUnit} strokeLinecap="round" strokeLinejoin="round"/>
            <Path testID="capture-selected-outline" d={territoryPath(selectedDefinition)} fill="none" stroke={visual.selected} strokeWidth={3*outlineUnit} strokeLinecap="round" strokeLinejoin="round"/>
          </>}
          </G>
        </Svg>
        <Pressable accessible={false} testID="capture-map-hit-surface" disabled={mapBlocked} onPress={event=>{if(moved.current||mapBlocked)return;const point={x:event.nativeEvent.locationX,y:event.nativeEvent.locationY},resolved=resolveMapTap(point);if(resolved&&resolved===selected){tapTerritory(resolved);return;}const {x,y}=projection.toMap(point),route=historyRoutes.map(route=>({route,distance:historyRouteDistance({x,y},route.segments)})).sort((a,b)=>a.distance-b.distance)[0];if(route&&route.distance<=12*outlineUnit&&onHistoryDetails&&!controlsDisabled)openHistoryRoute(route.route);else if(resolved)tapTerritory(resolved);else dismissPopup();}} style={[styles.hitSurface,{left:0,top:0,width:canvasWidth,height:canvasHeight}]}/>
        {historyRoutes.map(route=><Pressable key={`history-hit:${route.type}:${route.key}`} testID={`history-route-hit-${route.type}-${route.key}`} accessibilityRole="button" accessibilityLabel={`Player ${players.indexOf(route.actorId)+1} ${route.type==='fortified'?'fortification':'attack'} history: ${territoryById.get(route.from??'')?.name} to ${territoryById.get(route.to??'')?.name}`} accessibilityHint="Open individual events in chronological order." disabled={mapBlocked||controlsDisabled||!onHistoryDetails} onPress={event=>{
          if(mapBlocked||controlsDisabled||moved.current)return;
          const native=event?.nativeEvent,center=projection.toScreen(route.midpoint);
          const point=native&&Number.isFinite(native.pageX)&&Number.isFinite(native.pageY)?{x:native.pageX-origin.current.x,y:native.pageY-origin.current.y}:native&&Number.isFinite(native.locationX)&&Number.isFinite(native.locationY)?{x:center.x-22+native.locationX,y:center.y-22+native.locationY}:null;
          // Physical taps belong to the selected territory even under a history hit target.
          // Coordinate-free accessibility activation still opens this history button.
          if(point&&selected&&resolveMapTap(point)===selected){tapTerritory(selected);return;}
          openHistoryRoute(route);
        }} style={{position:'absolute',left:projection.toScreen(route.midpoint).x-22,top:projection.toScreen(route.midpoint).y-22,width:44,height:44}}/>)}
        {definitions.map(definition=>{const territory=territories[definition.id];if(!territory)return null;const seat=ownerIndex(territory.owner,players),neutral=seat<0,unclaimed=territory.owner===CAPTURE_UNCLAIMED_ACTOR,isSelected=selected===definition.id,legal=legalTargets.includes(definition.id),badgeMetrics=badgeMetricsById.get(definition.id)!,displayMarkerSize=badgeMetrics.height,centerX=projection.toScreen(captureLabelAnchor(definition)).x,centerY=projection.toScreen(captureLabelAnchor(definition)).y,targetLayout=captureBadgeTargetLayout({x:centerX,y:centerY},viewport,hitSize),{left,top}=targetLayout,markerOffset={transform:[{translateX:targetLayout.offsetX},{translateY:targetLayout.offsetY}]};
          const capitalStatus=captureCapitalStatus(capitals,players,definition.id,territory.owner);
          const figuresVisible=showTroopFigures&&territory.troops>0&&captureAnchorOnScreen(captureLabelAnchor(definition),{x:mapLeft,y:mapTop},fitScale,transform,viewport);
          const figureLayout=figuresVisible?figurePlacements.get(definition.id):null;
          return <Pressable key={definition.id} testID={`territory-${definition.id}`} accessibilityRole="button"
            accessibilityLabel={`${definition.name}, ${unclaimed?'unclaimed territory':neutral?'neutral buffer':`player ${seat+1}`}, ${territory.troops} troop${territory.troops===1?'':'s'}${capitalStatus?`, ${capitalStatus.label}`:''}${territory.commander?', commander present':''}${territory.fortress!==undefined?', fortress present':''}${isSelected?', selected territory':legal?', legal target':''}${previews[definition.id]!==undefined?`, preview: ${previews[definition.id]} troops after confirmation`:''}${history&&historyTerritoryIds.has(definition.id)?', tap for observed history':''}`}
            accessibilityState={{selected:isSelected,disabled:mapBlocked}} disabled={mapBlocked} onPress={event=>{if(moved.current||mapBlocked)return;const native=event?.nativeEvent;const point=native&&Number.isFinite(native.pageX)&&Number.isFinite(native.pageY)?{x:native.pageX-origin.current.x,y:native.pageY-origin.current.y}:native&&Number.isFinite(native.locationX)&&Number.isFinite(native.locationY)?{x:left+native.locationX,y:top+native.locationY}:null;tapTerritory(point?resolveMapTap(point)??definition.id:definition.id);}}
            style={({pressed})=>[styles.territory,{left,top,width:hitSize,height:hitSize,opacity:pressed?.7:1}]}>
            {figureLayout&&<View testID={`capture-figures-${definition.id}`} pointerEvents="none" accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[{position:'absolute',left:hitSize/2+figureLayout.x,top:hitSize/2+figureLayout.y,width:figureLayout.width,height:figureLayout.height},markerOffset]}><CaptureTroopFigures troops={territory.troops} color={neutral?'#68736c':seatColors[seat]!} size={figureLayout.size}/></View>}
            {isSelected&&<View testID="capture-selected-marker-edge" pointerEvents="none" style={[styles.markerHalo,{width:badgeMetrics.width+16,height:badgeMetrics.height+16,borderRadius:(badgeMetrics.height+16)/2,borderWidth:5,borderColor:'#071b1b',backgroundColor:'#071b1b88'},markerOffset]}/>}
            {(isSelected||legal)&&<View testID={isSelected?'capture-selected-marker-halo':`capture-target-marker-${definition.id}`} pointerEvents="none" style={[styles.markerHalo,{width:badgeMetrics.width+(isSelected?10:6),height:badgeMetrics.height+(isSelected?10:6),borderRadius:(badgeMetrics.height+(isSelected?10:6))/2,borderWidth:(isSelected?3:2),borderStyle:isSelected?'solid':'dashed',borderColor:isSelected?visual.selected:'#ffd666'},markerOffset]}/>}
            <CaptureArmyBadge territoryId={definition.id} ownerLabel={unclaimed?'?':neutral?'N':`P${seat+1}`} troops={territory.troops} color={unclaimed?'#334b53':neutral?'#68736c':seatColors[seat]!} mapStyle={mapStyle} compact={!fullBadges.has(definition.id)} size={markerSize} style={markerOffset}/>
            {capitalStatus&&<CaptureCapitalMarker territoryId={definition.id} originalSeat={capitalStatus.originalSeat} currentSeat={capitalStatus.currentSeat} originalColor={seatColors[capitalStatus.originalSeat]??'#555555'} currentColor={seatColors[capitalStatus.currentSeat]??'#68736c'} occupied={capitalStatus.occupied} style={[{left:hitSize/2-20,top:hitSize/2-badgeMetrics.height/2-(capitalStatus.occupied?38:30)},markerOffset]}/>}
            {territory.fortress!==undefined&&<View testID={`capture-fortress-${definition.id}`} pointerEvents="none" accessible={false} style={[{position:'absolute',left:hitSize/2+badgeMetrics.width/2+3,top:hitSize/2-12,width:24,height:24,backgroundColor:'#ece4d1',borderWidth:1,borderColor:'#4b4a41',borderRadius:3,alignItems:'center',justifyContent:'center'},markerOffset]}><CaptureFortressIcon size={24}/></View>}
            {territory.commander&&<View testID={`capture-commander-${definition.id}`} pointerEvents="none" accessible={false} style={[{position:'absolute',left:hitSize/2-badgeMetrics.width/2-(showTroopFigures?30:22),top:hitSize/2-(showTroopFigures?14:10),width:(showTroopFigures?28:20),height:(showTroopFigures?28:20),borderRadius:14,borderWidth:(showTroopFigures?0:1.5),borderColor:'#ffedaa',backgroundColor:'#25332f',alignItems:'center',justifyContent:'center'},markerOffset]}>{showTroopFigures?<View testID={`capture-commander-officer-${definition.id}`}><CaptureCommanderIcon size={28} color={neutral?'#68736c':seatColors[seat]!}/></View>:<CaptureCommanderIcon size={20} compact color={neutral?'#68736c':seatColors[seat]!}/>}</View>}
            {previews[definition.id]!==undefined&&<View testID={`capture-troop-preview-${definition.id}`} pointerEvents="none" style={[{position:'absolute',left:Math.max(0,Math.min(canvasWidth-64,centerX+displayMarkerSize/2))-left,top:Math.max(0,centerY-displayMarkerSize/2-20)-top,minWidth:32,paddingHorizontal:4,paddingVertical:2,borderRadius:4,backgroundColor:'#fff1a8',borderWidth:1,borderColor:'#132c2b'}]}><Copy allowFontScaling={false} style={{fontSize:12,lineHeight:16,fontWeight:'900',color:'#132c2b'}}>→ {previews[definition.id]}</Copy></View>}
            {!!deploymentTotals.get(definition.id)&&<View testID={`history-deployment-${definition.id}`} pointerEvents="none" style={[{position:'absolute',left:hitSize/2+badgeMetrics.width/2-2,top:hitSize/2-displayMarkerSize/2-9,paddingHorizontal:3,borderRadius:4,backgroundColor:'#17332f',borderWidth:1,borderColor:'#b8efb6'},markerOffset]}><Copy allowFontScaling={false} style={{fontSize:11,lineHeight:14,fontWeight:'900',color:'#d6ffcf'}}>+{deploymentTotals.get(definition.id)}</Copy></View>}
            {visibleLabels.has(definition.id)&&<Copy testID={`territory-label-${definition.id}`} allowFontScaling={false} numberOfLines={2} pointerEvents="none" style={[styles.name,{color:visual.label,backgroundColor:visual.labelBg,borderColor:visual.labelBorder},Platform.OS==='web'?({maxWidth:'none'} as never):undefined,{width:labelWidth,left:(hitSize-labelWidth)/2,top:hitSize/2+displayMarkerSize/2+(isSelected?8:2),paddingHorizontal:3,paddingVertical:1,borderWidth:1,borderRadius:3,fontSize:(largeLabels?14:12),lineHeight:(largeLabels?16:14)},markerOffset]}>{definition.name}</Copy>}
          </Pressable>;
        })}
      </View>
      {popupPositions&&popupDefinition&&<View testID="capture-territory-actions" pointerEvents="box-none" accessibilityRole="toolbar" accessibilityLabel={`Actions for ${popupDefinition.name}`} style={StyleSheet.absoluteFill}>{territoryActions.map((action,index)=><Pressable key={action} testID={`capture-territory-action-${action}`} accessibilityRole="button" accessibilityLabel={`${actionLabels[action]} from ${popupDefinition.name}`} accessibilityHint={action==='deploy'?'Choose troops before confirming.':action==='attack'?'Choose a highlighted destination, then confirm dice.':'Choose a highlighted destination, then confirm troops.'} onPress={()=>{const live={...popupLive.current};dismissPopup();if(live.popupTerritory===popupTerritory&&!live.disabled&&!live.controlsDisabled&&!live.controlsOpen&&live.actionTerritoryId===popupTerritory&&live.territoryActions.includes(action))live.onTerritoryAction?.(action);}} style={{position:'absolute',...popupPositions[index],...TERRITORY_ACTION_SIZE,borderRadius:22,borderWidth:2,borderColor:playerColor,backgroundColor:`${capturePlayerDarkColor(playerColor)}ee`,alignItems:'center',justifyContent:'center',shadowColor:'#000',shadowOpacity:.25,shadowRadius:4,elevation:4}}><Copy accessible={false} allowFontScaling={false} style={{color:'#fff',fontSize:25,lineHeight:28,fontWeight:'900'}}>{actionIcons[action]}</Copy><Copy accessible={false} maxFontSizeMultiplier={1.15} style={{color:'#fff',fontSize:13,lineHeight:18,fontWeight:'800'}}>{actionLabels[action]}</Copy></Pressable>)}</View>}
      {statusOverlay!=null&&!controlsOpen&&<View testID="capture-map-status-overlay" pointerEvents="box-none" style={StyleSheet.absoluteFill}>{statusOverlay}</View>}
    </View>
    {immersive?<View testID="capture-map-overlay-controls" pointerEvents="box-none" style={[styles.overlayControls,windowWidth<600&&{flexDirection:'column',maxWidth:'44%'}]}>
      <CaptureOverlayButton color={playerColor} ref={controlsRef} disabled={controlsDisabled} testID="capture-map-controls-trigger" label="Map controls" onPress={openControls}/>
      <CaptureOverlayButton color={playerColor} ref={regionsNode} disabled={controlsDisabled} label="Regions" onPress={openRegions}/>
    </View>:compact?<View style={styles.collapsedControls}>
      <Pressable ref={controlsRef} disabled={controlsDisabled} testID="capture-map-controls-trigger" accessibilityRole="button" accessibilityLabel="Map controls" onPress={openControls} style={[uiStyles.button,uiStyles.secondary,playerButton,{flex:1}]}><Copy style={[uiStyles.buttonText,playerButtonText]}>Map controls</Copy></Pressable>
      {viewMode==='regions'&&<Pressable ref={regionsNode} accessibilityRole="button" accessibilityLabel="Regions" disabled={controlsDisabled} onPress={openRegions} style={[uiStyles.button,uiStyles.secondary,playerButton]}><Copy style={[uiStyles.buttonText,playerButtonText]}>Regions</Copy></Pressable>}
    </View>:<View pointerEvents={controlsDisabled?'none':'auto'} accessibilityElementsHidden={controlsDisabled} importantForAccessibility={controlsDisabled?'no-hide-descendants':'auto'} style={{gap:5}}>{controls}</View>}
    </View>
    {controlsOpen&&(inWindowControls?<CaptureInWindowDialog compact={collapsed} title={mapDialog==='regions'?'Regions':'Map controls'} onClose={closeMapDialog}>{mapDialog==='regions'?regionLegend:<>{controls}{troopLegend}</>}</CaptureInWindowDialog>:<BoardGameDialog closeIcon title={mapDialog==='regions'?'Regions':'Map controls'} onClose={closeMapDialog}>{mapDialog==='regions'?regionLegend:<>{controls}{troopLegend}</>}</BoardGameDialog>)}
  </View>;
}

const styles=StyleSheet.create({
  immersiveShell:{gap:0},immersiveViewport:{borderWidth:0,borderRadius:0},overlayControls:{position:'absolute',left:8,bottom:8,flexDirection:'row',gap:6},collapsedControls:{flexDirection:'row',gap:6},
  shell:{flex:1,minHeight:0,width:'100%',gap:5},viewport:{flex:1,minHeight:0,width:'100%',overflow:'hidden',borderRadius:10,borderWidth:3,borderColor:'#263d38',backgroundColor:'#102c2e'},
  canvas:{position:'absolute',left:0,top:0},plotFrame:{position:'absolute',borderWidth:1,borderColor:'#73908766'},vectorMap:{position:'absolute'},hitSurface:{position:'absolute',backgroundColor:'transparent'},
  gridVertical:{position:'absolute',top:0,bottom:0,width:1,backgroundColor:'#6d8c8330'},gridHorizontal:{position:'absolute',left:0,right:0,height:1,backgroundColor:'#6d8c8330'},
  territory:{position:'absolute',alignItems:'center',justifyContent:'center'},markerHalo:{position:'absolute',borderStyle:'solid'},marker:{alignItems:'center',justifyContent:'center',borderColor:'#fff4d1'},troops:{color:'#fffdf0',fontWeight:'900',textAlign:'center',textShadowColor:'#101a18',textShadowRadius:2},
  name:{position:'absolute',textAlign:'center',fontWeight:'900',color:'#fff6d9',backgroundColor:'#162723ed',borderWidth:1,borderColor:'#c7b982',letterSpacing:.15},
  viewToggle:{height:48,minHeight:48,flexDirection:'row',alignSelf:'center',borderRadius:8,borderWidth:1,borderColor:'#344b45',backgroundColor:'#1a2d29',overflow:'hidden'},labelChoice:{minWidth:64,minHeight:48,alignItems:'center',justifyContent:'center',borderLeftWidth:1,borderColor:'#344b45'},viewChoice:{minWidth:100,minHeight:48,paddingHorizontal:16,alignItems:'center',justifyContent:'center'},viewChoiceSelected:{borderWidth:2,borderColor:'#fffdf0'},viewChoiceText:{fontSize:11,lineHeight:14,fontWeight:'900',letterSpacing:.8,color:'#bfcfc7'},viewChoiceTextSelected:{color:'#172824'},
  inlineViewChoice:{minWidth:64,paddingHorizontal:6,flex:1},
  regionLegend:{width:'100%',gap:8},regionCard:{width:'100%',minHeight:76,flexDirection:'row',alignItems:'stretch',borderRadius:8,borderWidth:2,backgroundColor:'#1a2d29',overflow:'hidden'},regionCardSelected:{borderColor:'#ffffff',borderWidth:3},regionSwatch:{width:12},regionCardCopy:{flex:1,minWidth:0,justifyContent:'center',paddingHorizontal:8,paddingVertical:4},regionName:{fontSize:12,lineHeight:14,fontWeight:'900',color:'#fff6d9'},regionBonus:{fontSize:12,lineHeight:14,fontWeight:'900',color:'#fffdf0'},regionOwnership:{fontSize:11,lineHeight:14,fontWeight:'700',color:'#fffdf0'},
  commandRail:{height:48,width:'100%',flexDirection:'row',gap:4,alignItems:'stretch',paddingLeft:8,borderRadius:8,backgroundColor:'#1a2d29',borderWidth:1,borderColor:'#344b45',overflow:'hidden'},readout:{flex:1,minWidth:0,justifyContent:'center'},readoutTitle:{fontSize:9,lineHeight:11,fontWeight:'900',letterSpacing:.8,color:'#e9dcad'},readoutScale:{fontSize:11,lineHeight:14,fontWeight:'800',color:'#86aa9d'},
  commandButton:{width:48,minHeight:48,alignItems:'center',justifyContent:'center',backgroundColor:'#ded5b7',borderLeftWidth:1,borderColor:'#42544c'},zoomText:{fontSize:25,lineHeight:28,fontWeight:'900',color:'#172824'},commandText:{fontSize:10,lineHeight:12,fontWeight:'900',letterSpacing:.3,color:'#172824'},
});
