import React from 'react';
import {BackHandler,Platform,Text,StyleSheet} from 'react-native';
import {cleanup,fireEvent,render} from '@testing-library/react-native';
import {CaptureActionSheet,captureActionSheetLayout} from './CaptureActionSheet';
import {CaptureTurnNotice} from './CaptureTurnNotice';
afterEach(()=>{cleanup();jest.restoreAllMocks();});
test('action sheet leaves the map outside it interactive, with full-size minimize control',()=>{
 const minimize=jest.fn(),close=jest.fn();const view=render(<CaptureActionSheet title="Defend" onClose={close} dismissible={false} onMinimize={minimize}><Text>Pending decision</Text></CaptureActionSheet>);
 expect(view.getByTestId('capture-action-overlay').props.pointerEvents).toBe('box-none');
 expect(view.getByTestId('capture-action-sheet').props.accessibilityViewIsModal).toBe(false);
 expect(StyleSheet.flatten(view.getByTestId('capture-action-minimize').props.style)).toMatchObject({width:48,minHeight:48});
 fireEvent.press(view.getByRole('button',{name:'Minimize battle response'}));expect(minimize).toHaveBeenCalledTimes(1);expect(close).not.toHaveBeenCalled();
});
test('minimized response keeps a restore control without a backdrop or card contents',()=>{
 const restore=jest.fn(),close=jest.fn();const view=render(<CaptureActionSheet title="Defend" onClose={close} minimized onRestore={restore}><Text>Secret cards</Text></CaptureActionSheet>);
 expect(view.queryByText('Secret cards')).toBeNull();expect(view.queryByTestId('capture-action-overlay')).toBeNull();
 expect(view.getByTestId('capture-action-minimized').props.pointerEvents).toBe('box-none');
 fireEvent.press(view.getByRole('button',{name:'Resume battle response'}));expect(restore).toHaveBeenCalledTimes(1);expect(close).not.toHaveBeenCalled();
});
test('hardware back minimizes a mandatory choice instead of continuing or dismissing it',()=>{
 jest.replaceProperty(Platform,'OS','android');
 let back:undefined|(()=>boolean|null|undefined);jest.spyOn(BackHandler,'addEventListener').mockImplementation((_name,handler)=>{back=handler;return {remove:jest.fn()};});
 const minimize=jest.fn(),close=jest.fn();render(<CaptureActionSheet title="Defend" onClose={close} dismissible={false} onMinimize={minimize}><Text>Pending</Text></CaptureActionSheet>);
 expect(back?.()).toBe(true);expect(minimize).toHaveBeenCalledTimes(1);expect(close).not.toHaveBeenCalled();
});
test('layouts keep mobile landscape map room and have safe fallback for narrow windows',()=>{
 expect(captureActionSheetLayout(820,360)).toEqual({landscape:true,width:360,maxHeight:344});
 expect(captureActionSheetLayout(390,844)).toEqual({landscape:false,width:374,maxHeight:828});
 for(const width of [280,320,480,600,820,1200])for(const height of [240,320,600,900]){
  const layout=captureActionSheetLayout(width,height);expect(layout.width).toBeLessThanOrEqual(width-16);expect(layout.maxHeight).toBeLessThanOrEqual(height-16);
 }
});
test('turn notice contains only turn title, player identity and prominent Okay action',()=>{
 const close=jest.fn();const view=render(<CaptureTurnNotice playerNumber={3} color="#276f65" detail="Meta guidance should not appear" onClose={close}/>);
 expect(view.getByText('Your turn')).toBeTruthy();expect(view.getByText('Player 3')).toBeTruthy();expect(view.queryByText(/Ready for|Take your time|Meta guidance/)).toBeNull();
 fireEvent.press(view.getByRole('button',{name:'Okay'}));expect(close).toHaveBeenCalledTimes(1);
});
test('camera panel measurement waits for final safe-area width',()=>{
 const measured=jest.fn();const view=render(<CaptureActionSheet title="Defend" onClose={()=>{}} onPanelLayout={measured}><Text>Decision</Text></CaptureActionSheet>);
 fireEvent(view.getByTestId('capture-action-sheet'),'layout',{nativeEvent:{layout:{width:360,height:220}}});
 expect(measured).not.toHaveBeenCalled();
 fireEvent(view.getByTestId('capture-action-overlay'),'layout',{nativeEvent:{layout:{width:600,height:320}}});
 expect(measured).not.toHaveBeenCalled();
 fireEvent(view.getByTestId('capture-action-sheet'),'layout',{nativeEvent:{layout:{width:280,height:240}}});
 expect(measured).toHaveBeenLastCalledWith({width:280,height:240});
});
