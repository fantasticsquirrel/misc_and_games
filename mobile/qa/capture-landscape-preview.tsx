/** QA-only entry: actual App and game components, deterministic LAN test data.
 * Never imported by mobile/index.ts or included in the production export. */
import '@expo/metro-runtime';
import React from 'react';
import { registerRootComponent } from 'expo';
import { createCaptureGame, captureGlobeGameModule, applyCaptureAction, type CaptureAction } from '@little-game-hub/game-capture-globe';
import type { LanMultiplayerClient } from '@little-game-hub/multiplayer-client';
import App from '../src/App';
import { createStore } from '../src/storage/store';

let state=createCaptureGame({mapId:'earth-classic-v1',seed:193},['seat_1','seat_2','seat_3','seat_4','seat_5'],{random:{integer:()=>0}});
const myTurn=typeof window!=='undefined'&&window.location.search.includes('turn=you');
if(!myTurn)state={...state,turnIndex:1};
const listeners=new Set<()=>void>();
let revision=0;
function match(){const viewer={kind:'actor' as const,actorId:'seat_1'},phase=captureGlobeGameModule.getPhase(state);return {
  matchId:'44444444-4444-4444-8444-444444444444',roomId:'33333333-3333-4333-8333-333333333333',gameId:'capture-globe.conquest.v1',revision,lifecycle:'active',viewer,
  state:captureGlobeGameModule.projectState(state,viewer),phase,availableActions:captureGlobeGameModule.availableActions(state,'seat_1'),outcome:captureGlobeGameModule.getOutcome(state),computerTurn:null,
  controls:{drawOffer:null,rematchOffer:null,rematchMatchId:null,available:['resign']},events:[],reconciliation:{requestedRevision:revision,currentRevision:revision,completeEventWindow:true},
};}
let snapshot={stage:'match',gameId:'capture-globe.conquest.v1',match:match(),pending:null,connectivity:'connected',error:null,notice:null,connection:null,server:null,identity:{playerId:'fixture-player',displayName:'QA player'},roomCode:'DEMO1234',room:{id:'33333333-3333-4333-8333-333333333333',members:[{playerId:'fixture-player',role:'host'}]}};
const noop=async()=>{};
const client={getSnapshot:()=>snapshot,subscribe:(callback:()=>void)=>{listeners.add(callback);return()=>listeners.delete(callback);},pause:()=>{},resume:noop,selectGame:noop,leaveScreen:()=>{},reconcile:noop,reconnect:noop,
  sendAction:async(action:CaptureAction)=>{const next=applyCaptureAction(state,'seat_1',action,{commandId:`fixture-${revision}`,nowMs:0,random:{integer:()=>0}});if(next.accepted){state=next.state;revision++;snapshot={...snapshot,match:match()};listeners.forEach(callback=>callback());}},
  sendLifecycle:noop,advanceComputers:noop,retryPending:noop,openMatch:noop,watchRematch:noop,leaveRoom:noop,
} as unknown as LanMultiplayerClient;
const store=createStore({getItem:async()=>null,setItem:async()=>{}});
function CaptureLandscapePreview(){return <App store={store} multiplayer={client}/>;}
registerRootComponent(CaptureLandscapePreview);
