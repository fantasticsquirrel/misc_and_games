import React from 'react';
import {act,cleanup,render} from '@testing-library/react-native';
import {AccessibilityInfo,AppState,BackHandler,Platform,Text} from 'react-native';
import {captureWebFocusRestorer,focusCaptureElement,subscribeCapturePanelBack} from './panelPlatform';
import {CaptureActionSheet} from './CaptureActionSheet';
import {CaptureInWindowDialog} from './CaptureInWindowDialog';

afterEach(()=>{cleanup();jest.restoreAllMocks();});

function webDocument(){
 jest.replaceProperty(Platform,'OS','web');AppState.currentState='active';
 const listeners=new Map<string,(event:any)=>void>();
 const body={},previous={isConnected:true,focus:jest.fn()};
 const document={querySelector:jest.fn(()=>null as unknown),body,activeElement:previous as unknown,addEventListener:jest.fn((name:string,callback:(event:any)=>void)=>listeners.set(name,callback)),removeEventListener:jest.fn((name:string)=>listeners.delete(name))};
 const descriptor=Object.getOwnPropertyDescriptor(globalThis,'document');
 Object.defineProperty(globalThis,'document',{configurable:true,value:document});
 const restore=()=>{if(descriptor)Object.defineProperty(globalThis,'document',descriptor);else delete (globalThis as any).document;};
 const nativeFocus=jest.spyOn(require('react-native'),'findNodeHandle').mockImplementation(()=>{throw new Error('native handle on web');});
 const back=jest.spyOn(BackHandler,'addEventListener').mockImplementation(()=>{throw new Error('native BackHandler on web');});
 const accessibilityFocus=jest.spyOn(AccessibilityInfo,'setAccessibilityFocus').mockImplementation(()=>{throw new Error('native accessibility focus on web');});
 return {document,listeners,previous,restore,nativeFocus,back,accessibilityFocus};
}

test('web focuses DOM elements and restores focus only when it has not moved outside the panel',()=>{
 const h=webDocument();try{
  const target={tabIndex:-1,focus:jest.fn(),getAttribute:jest.fn(()=>null),setAttribute:jest.fn()};
  expect(focusCaptureElement(target)).toBe(true);expect(target.focus).toHaveBeenCalledWith({preventScroll:true});expect(target.setAttribute).toHaveBeenCalledWith('tabindex','-1');
  const inside={},outside={},panel={contains:(node:unknown)=>node===inside};
  const restore=captureWebFocusRestorer(panel);h.document.activeElement=inside;restore();expect(h.previous.focus).toHaveBeenCalledTimes(1);
  h.document.activeElement=outside;restore();expect(h.previous.focus).toHaveBeenCalledTimes(1);
  expect(h.nativeFocus).not.toHaveBeenCalled();expect(h.accessibilityFocus).not.toHaveBeenCalled();
 }finally{h.restore();}
});

test.each(['action','private'] as const)('%s web panel uses Escape with no native back/focus calls and removes its handler',kind=>{
 const h=webDocument();try{
  const close=jest.fn(),back=jest.fn();
  const props={title:'Deploy',onClose:close,onBack:back};
  const view=render(kind==='action'?<CaptureActionSheet {...props}><Text>Amount</Text></CaptureActionSheet>:<CaptureInWindowDialog {...props}><Text>Amount</Text></CaptureInWindowDialog>);
  const event={key:'Escape',defaultPrevented:false,preventDefault:jest.fn(),stopPropagation:jest.fn()};
  act(()=>h.listeners.get('keydown')!(event));expect(back).toHaveBeenCalledTimes(1);expect(close).not.toHaveBeenCalled();expect(event.preventDefault).toHaveBeenCalledTimes(1);
  view.unmount();expect(h.listeners.has('keydown')).toBe(false);expect(h.back).not.toHaveBeenCalled();expect(h.nativeFocus).not.toHaveBeenCalled();
 }finally{h.restore();}
});

test('Escape minimizes mandatory web response but never commits or dismisses it',()=>{
 const h=webDocument();try{
  const minimize=jest.fn(),close=jest.fn();
  const view=render(<CaptureActionSheet title="Defend" onClose={close} dismissible={false} onMinimize={minimize}><Text>Cards</Text></CaptureActionSheet>);
  const event=()=>({key:'Escape',defaultPrevented:false,preventDefault:jest.fn(),stopPropagation:jest.fn()});
  act(()=>h.listeners.get('keydown')!(event()));expect(minimize).toHaveBeenCalledTimes(1);expect(close).not.toHaveBeenCalled();
  view.rerender(<CaptureActionSheet title="Defend" onClose={close} dismissible={false} onMinimize={minimize} minimized><Text>Cards</Text></CaptureActionSheet>);
  act(()=>h.listeners.get('keydown')!(event()));expect(minimize).toHaveBeenCalledTimes(1);expect(close).not.toHaveBeenCalled();
  view.unmount();
 }finally{h.restore();}
});

test('Android retains native accessibility focus and removable hardware Back',()=>{
 jest.replaceProperty(Platform,'OS','android');
 jest.spyOn(require('react-native'),'findNodeHandle').mockReturnValue(81);
 const focus=jest.spyOn(AccessibilityInfo,'setAccessibilityFocus').mockImplementation(()=>{}),remove=jest.fn();
 const back=jest.spyOn(BackHandler,'addEventListener').mockReturnValue({remove});
 expect(focusCaptureElement({})).toBe(true);expect(focus).toHaveBeenCalledWith(81);
 const handle=()=>true,unsubscribe=subscribeCapturePanelBack(handle);expect(back).toHaveBeenCalledWith('hardwareBackPress',handle);unsubscribe();expect(remove).toHaveBeenCalledTimes(1);
});


test('web Escape chooses the newest panel before an older mandatory response, with idempotent cleanup',()=>{
 const h=webDocument();try{
  const older=jest.fn(()=>true),newer=jest.fn(()=>true);
  const removeOlder=subscribeCapturePanelBack(older),removeNewer=subscribeCapturePanelBack(newer);
  const event=()=>({key:'Escape',defaultPrevented:false,preventDefault:jest.fn(),stopPropagation:jest.fn()});
  h.listeners.get('keydown')!(event());expect(newer).toHaveBeenCalledTimes(1);expect(older).not.toHaveBeenCalled();
  removeNewer();removeNewer();h.listeners.get('keydown')!(event());expect(older).toHaveBeenCalledTimes(1);
  removeOlder();expect(h.listeners.size).toBe(0);expect(h.document.addEventListener).toHaveBeenCalledTimes(1);expect(h.document.removeEventListener).toHaveBeenCalledTimes(1);
 }finally{h.restore();}
});

test('web programmatic focus does not remove a button from its normal Tab order',()=>{
 const h=webDocument();try{
  const button={tabIndex:0,focus:jest.fn(),getAttribute:()=>null,setAttribute:jest.fn()};
  expect(focusCaptureElement(button)).toBe(true);expect(button.setAttribute).not.toHaveBeenCalled();
 }finally{h.restore();}
});


test('a native web Modal owns Escape without also dismissing the underlying action sheet',()=>{
 const h=webDocument();try{
  const underlying=jest.fn(()=>true),unsubscribe=subscribeCapturePanelBack(underlying);
  const event={key:'Escape',defaultPrevented:false,preventDefault:jest.fn(),stopPropagation:jest.fn()};
  h.document.querySelector.mockReturnValue({});h.listeners.get('keydown')!(event);
  expect(underlying).not.toHaveBeenCalled();expect(event.preventDefault).not.toHaveBeenCalled();
  h.document.querySelector.mockReturnValue(null);h.listeners.get('keydown')!(event);
  expect(underlying).toHaveBeenCalledTimes(1);unsubscribe();
 }finally{h.restore();}
});
