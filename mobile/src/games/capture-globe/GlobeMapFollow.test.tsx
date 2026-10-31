import React from 'react';
import {PanResponder,Platform,StyleSheet,View} from 'react-native';
import {act,cleanup,fireEvent,render} from '@testing-library/react-native';
import {createCaptureGame,getCaptureMap} from '@little-game-hub/game-capture-globe';
import {GlobeMap,type CaptureMapCameraRequest} from './GlobeMap';
import * as webGestures from './webMapGestures';
import type {MapTransform} from './gestures';

const state=createCaptureGame({mapId:'earth-classic-v1',seed:91},['seat_1','seat_2'],{random:{integer:()=>0}});
const base={mapId:state.mapId,territories:state.territories,players:state.players.map(player=>player.actorId),selected:'alaska',onTerritory:jest.fn()};
const request=(key:string,territoryIds=['egypt']):CaptureMapCameraRequest=>({key,territoryIds});
const transform=(view:ReturnType<typeof render>)=>{const m=view.getByTestId('capture-map-camera',{includeHiddenElements:true}).props.matrix as number[],v=view.getByTestId('capture-map-vectors',{includeHiddenElements:true}).props;const w=Number(v.bbWidth),h=Number(v.bbHeight),map=getCaptureMap(state.mapId),fit=Math.min(w/map.width,h/map.height);return[{translateX:m[4]!+map.width*m[0]!/2-w/2},{translateY:m[5]!+map.height*m[0]!/2-h/2},{scale:m[0]!/fit}];};
const layout=(view:ReturnType<typeof render>,width=1024,height=459)=>act(()=>view.getByTestId('capture-map',{includeHiddenElements:true}).props.onLayout({nativeEvent:{layout:{width,height}}}));
afterEach(()=>{cleanup();jest.restoreAllMocks();base.onTerritory.mockClear();});

test('follow camera frames activity only after layout, leaving selection and territory actions alone',()=>{
  const manual=jest.fn(),view=render(<GlobeMap {...base} cameraRequest={request('event:1')} onManualCameraChange={manual}/>);
  expect(transform(view)).toContainEqual({scale:1});layout(view);
  expect(transform(view).find(value=>'scale' in value)!.scale).toBeGreaterThan(1);
  expect(view.getByTestId('territory-alaska').props.accessibilityState.selected).toBe(true);
  expect(view.getByTestId('territory-egypt').props.accessibilityState.selected).toBe(false);
  expect(manual).not.toHaveBeenCalled();expect(base.onTerritory).not.toHaveBeenCalled();
  const applied=transform(view);view.rerender(<GlobeMap {...base} cameraRequest={request('event:1',['brazil'])} onManualCameraChange={manual}/>);
  expect(transform(view)).toEqual(applied);
  layout(view,812,375);const resized=transform(view);
  view.rerender(<GlobeMap {...base} cameraRequest={request('event:1')} onManualCameraChange={manual}/>);
  expect(transform(view)).toEqual(resized);expect(manual).not.toHaveBeenCalled();
});

test('the newest activity waits behind map controls and external dialogs without opening or closing them',()=>{
  const view=render(<GlobeMap {...base} immersive/>);layout(view);
  fireEvent.press(view.getByRole('button',{name:'Map controls'}));
  view.rerender(<GlobeMap {...base} immersive cameraRequest={request('event:1')}/>);
  view.rerender(<GlobeMap {...base} immersive cameraRequest={request('event:2',['brazil'])}/>);
  expect(view.getByRole('header',{name:'Map controls'})).toBeTruthy();expect(transform(view)).toContainEqual({scale:1});
  fireEvent.press(view.getByRole('button',{name:'Close'}));const latest=transform(view);
  expect(latest.find(value=>'scale' in value)!.scale).toBeGreaterThan(1);
  view.rerender(<GlobeMap {...base} immersive disabled cameraRequest={request('event:3')}/>);
  expect(transform(view)).toEqual(latest);
  view.rerender(<GlobeMap {...base} immersive cameraRequest={request('event:3')}/>);
  expect(transform(view)).not.toEqual(latest);
});

test('manual zoom, fit and reset stop following and consume activity queued behind the controls',()=>{
  const manual=jest.fn(),view=render(<GlobeMap {...base} immersive onManualCameraChange={manual}/>);layout(view);
  fireEvent.press(view.getByRole('button',{name:'Map controls'}));
  view.rerender(<GlobeMap {...base} immersive cameraRequest={request('event:1')} onManualCameraChange={manual}/>);
  fireEvent.press(view.getByRole('button',{name:'Zoom in'}));expect(manual).toHaveBeenCalledTimes(1);const zoomed=transform(view);
  fireEvent.press(view.getByRole('button',{name:'Close'}));expect(transform(view)).toEqual(zoomed);
  view.rerender(<GlobeMap {...base} immersive cameraRequest={request('event:1')} onManualCameraChange={manual}/>);
  expect(transform(view)).toEqual(zoomed);
  fireEvent.press(view.getByRole('button',{name:'Map controls'}));
  fireEvent.press(view.getByRole('button',{name:'Fit map'}));
  fireEvent.press(view.getByRole('button',{name:'Reset map and selection'}));expect(manual).toHaveBeenCalledTimes(3);
});

test('an AI turn may disable territory actions while explicitly allowing the follow camera',()=>{
  const manual=jest.fn(),view=render(<GlobeMap {...base} disabled cameraBlocked={false} cameraRequest={request('ai:1')} onManualCameraChange={manual}/>);layout(view);
  expect(transform(view).find(value=>'scale' in value)!.scale).toBeGreaterThan(1);
  expect(view.getByTestId('territory-egypt').props.accessibilityState.disabled).toBe(true);
  expect(base.onTerritory).not.toHaveBeenCalled();expect(manual).not.toHaveBeenCalled();
});

test('native manual pan/pinch starts cancel following but layout and camera requests do not',()=>{
  jest.replaceProperty(Platform,'OS','android');const responder=jest.spyOn(PanResponder,'create'),manual=jest.fn();
  const view=render(<GlobeMap {...base} cameraRequest={request('event:1')} onManualCameraChange={manual}/>);layout(view);
  expect(manual).not.toHaveBeenCalled();
  const config=responder.mock.calls.at(-1)![0];
  act(()=>config.onPanResponderGrant!({nativeEvent:{touches:[{identifier:1,pageX:100,pageY:100}]}} as never,{} as never));
  expect(manual).toHaveBeenCalledTimes(1);
});

test('web wheel and pointer camera changes notify the latest observer, not programmatic framing',()=>{
  jest.replaceProperty(Platform,'OS','web');
  let pointerChange:((value:MapTransform)=>void)|undefined;
  jest.spyOn(webGestures,'installWebMapGestures').mockImplementation((_node,_viewport,_content,_transform,change)=>{pointerChange=change;return()=>{};});
  const listeners=new Map<string,(event:unknown)=>void>(),node={measureInWindow:(callback:(x:number,y:number)=>void)=>callback(0,0),getBoundingClientRect:()=>({left:0,top:0}),addEventListener:(type:string,listener:(event:unknown)=>void)=>listeners.set(type,listener),removeEventListener:(type:string)=>listeners.delete(type)};
  // React Native's Jest View owns refs on its class instance, unlike RN Web's DOM View.
  const prototype=View.prototype as unknown as Record<string,unknown>,keys=['addEventListener','removeEventListener','getBoundingClientRect'] as const;
  const descriptors=keys.map(key=>Object.getOwnPropertyDescriptor(prototype,key));
  keys.forEach(key=>Object.defineProperty(prototype,key,{configurable:true,writable:true,value:node[key]}));
  let view:ReturnType<typeof render>|undefined;
  try{
    const manual=jest.fn(),latest=jest.fn();view=render(<GlobeMap {...base} cameraRequest={request('event:1')} onManualCameraChange={manual}/>);layout(view);
    expect(manual).not.toHaveBeenCalled();expect(pointerChange).toBeDefined();expect(listeners.has('wheel')).toBe(true);
    view.rerender(<GlobeMap {...base} cameraRequest={request('event:1')} onManualCameraChange={latest}/>);
    act(()=>listeners.get('wheel')!({deltaY:-120,clientX:500,clientY:220,preventDefault:jest.fn()}));expect(latest).toHaveBeenCalledTimes(1);
    act(()=>pointerChange!({scale:2,x:20,y:10}));expect(latest).toHaveBeenCalledTimes(2);expect(manual).not.toHaveBeenCalled();
  }finally{view?.unmount();keys.forEach((key,index)=>{const descriptor=descriptors[index];if(descriptor)Object.defineProperty(prototype,key,descriptor);else delete prototype[key];});}
});

test('cleared, unknown and seam-spanning requests never manufacture a selection',()=>{
  const view=render(<GlobeMap {...base} cameraRequest={request('event:1')}/>);layout(view);const applied=transform(view);
  view.rerender(<GlobeMap {...base} cameraRequest={null}/>);expect(transform(view)).toEqual(applied);
  view.rerender(<GlobeMap {...base} cameraRequest={request('event:2',['missing'])}/>);expect(transform(view)).toEqual(applied);
  view.rerender(<GlobeMap {...base} cameraRequest={request('event:3',['alaska','kamchatka'])}/>);expect(transform(view)).toEqual([{translateX:0},{translateY:0},{scale:1}]);
  expect(base.onTerritory).not.toHaveBeenCalled();expect(view.getByTestId('territory-alaska').props.accessibilityState.selected).toBe(true);
});

test('status overlay stays inside the map viewport without affecting its layout and hides behind controls',()=>{
  const manual=jest.fn(),view=render(<GlobeMap {...base} immersive onManualCameraChange={manual} statusOverlay={<View testID="battle-banner" pointerEvents="none"/>}/>);layout(view);
  const overlay=view.getByTestId('capture-map-status-overlay');expect(overlay.props.pointerEvents).toBe('box-none');
  expect(StyleSheet.flatten(overlay.props.style)).toEqual({position:'absolute',left:0,right:0,top:0,bottom:0});
  expect(view.getByTestId('battle-banner').props.pointerEvents).toBe('none');
  fireEvent.press(view.getByRole('button',{name:'Map controls'}));expect(view.queryByTestId('capture-map-status-overlay',{includeHiddenElements:true})).toBeNull();
  fireEvent.press(view.getByRole('button',{name:'Close'}));expect(view.getByTestId('battle-banner')).toBeTruthy();expect(manual).not.toHaveBeenCalled();
});

test('banner inset changes affect only the next fresh request, not an already-followed event',()=>{
  const view=render(<GlobeMap {...base} cameraRequest={request('event:1')}/>);layout(view);const applied=transform(view);
  view.rerender(<GlobeMap {...base} cameraRequest={request('event:1')} cameraBottomInset={160}/>);expect(transform(view)).toEqual(applied);
  view.rerender(<GlobeMap {...base} cameraRequest={request('event:2')} cameraBottomInset={160}/>);
  expect(transform(view)).not.toEqual(applied);
  expect(transform(view).find(value=>'translateY' in value)!.translateY).toBeLessThan(applied.find(value=>'translateY' in value)!.translateY!);
});

test('battle decision framing respects the side sheet once, and restoring it preserves manual inspection',()=>{
  const battle={...request('pending:1',['alaska','kamchatka']),fitToVisibleArea:true};
  const view=render(<GlobeMap {...base} immersive cameraBlocked={false} cameraRequest={battle} cameraRightInset={341}/>);layout(view,812,375);
  const focused=transform(view);expect(focused.find(value=>'translateX' in value)!.translateX).not.toBe(0);
  view.rerender(<GlobeMap {...base} immersive cameraBlocked={false} cameraRequest={battle} cameraRightInset={0}/>);
  expect(transform(view)).toEqual(focused);
  fireEvent.press(view.getByRole('button',{name:'Map controls'}));fireEvent.press(view.getByRole('button',{name:'Zoom in'}));fireEvent.press(view.getByRole('button',{name:'Close'}));
  const explored=transform(view);expect(explored).not.toEqual(focused);
  view.rerender(<GlobeMap {...base} immersive cameraBlocked={false} cameraRequest={battle} cameraRightInset={341}/>);
  expect(transform(view)).toEqual(explored);
  view.rerender(<GlobeMap {...base} immersive cameraBlocked={false} cameraRequest={{...battle,key:'pending:2'}} cameraRightInset={341}/>);
  expect(transform(view)).toEqual(focused);expect(base.onTerritory).not.toHaveBeenCalled();
});

test('explicit decision camera can frame with map menus disabled but respects privacy blocking',()=>{
  const battle={...request('pending:1',['alaska','kamchatka']),fitToVisibleArea:true};
  const view=render(<GlobeMap {...base} controlsDisabled cameraBlocked cameraRequest={battle} cameraRightInset={341}/>);layout(view,812,375);
  expect(transform(view)).toContainEqual({scale:1});
  view.rerender(<GlobeMap {...base} controlsDisabled cameraBlocked={false} cameraRequest={battle} cameraRightInset={341}/>);
  expect(transform(view).find(value=>'translateX' in value)!.translateX).not.toBe(0);
  const focused=transform(view);
  view.rerender(<GlobeMap {...base} controlsDisabled cameraBlocked={false} cameraRequest={request('ordinary-follow')}/>);
  expect(transform(view)).toEqual(focused);
});
