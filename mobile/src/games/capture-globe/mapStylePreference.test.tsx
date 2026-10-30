import React from 'react';
import {act,fireEvent,render,waitFor} from '@testing-library/react-native';
import {CaptureMapStylePicker} from './CaptureMapStylePicker';
import {CAPTURE_MAP_STYLE_KEY,createMapStylePreferenceStore,parseCaptureMapStyle,useCaptureMapStyle} from './mapStylePreference';
function Fixture({store}:{store:ReturnType<typeof createMapStylePreferenceStore>}){const preference=useCaptureMapStyle(store);return <CaptureMapStylePicker preference={preference}/>;}
function storage(raw:string|null=null){return {getItem:jest.fn(async()=>raw),setItem:jest.fn(async(_key:string,value:string)=>{raw=value;}),raw:()=>raw};}
test('missing and invalid persisted choices fall back to Classic without writes',async()=>{
 for(const raw of [null,'bad','{}','{"version":2,"style":"night-command"}','{"version":1,"style":"campaign-table"}'])expect(parseCaptureMapStyle(raw)).toBe('classic');
 const data=storage('bad'),store=createMapStylePreferenceStore(data),view=render(<Fixture store={store}/>);await waitFor(()=>expect(view.getByRole('radio',{name:'Classic map style'}).props.accessibilityState.disabled).toBe(false));expect(data.setItem).not.toHaveBeenCalled();
});
test('loads stored style, saves selection, and a new store reads durable choice',async()=>{
 const data=storage(JSON.stringify({version:1,style:'night-command'})),store=createMapStylePreferenceStore(data),view=render(<Fixture store={store}/>);
 await waitFor(()=>expect(view.getByRole('radio',{name:'Night Command map style'}).props.accessibilityState.checked).toBe(true));
 fireEvent.press(view.getByRole('radio',{name:'Coastal Atlas map style'}));await waitFor(()=>expect(data.raw()).toBe(JSON.stringify({version:1,style:'coastal-atlas'})));
 expect(data.setItem).toHaveBeenCalledWith(CAPTURE_MAP_STYLE_KEY,JSON.stringify({version:1,style:'coastal-atlas'}));view.unmount();
 const next=render(<Fixture store={createMapStylePreferenceStore(data)}/>);await waitFor(()=>expect(next.getByRole('radio',{name:'Coastal Atlas map style'}).props.accessibilityState.checked).toBe(true));
});
test('shared subscribers stay in sync, rapid selections serialize and same selection is a no-op',async()=>{
 const data=storage(),store=createMapStylePreferenceStore(data);const first=render(<Fixture store={store}/>),second=render(<Fixture store={store}/>);await act(async()=>{});
 let complete!:()=>void;data.setItem.mockImplementationOnce(()=>new Promise<void>(resolve=>{complete=resolve;}));
 act(()=>store.setStyle('coastal-atlas'));await act(async()=>{});act(()=>{store.setStyle('night-command');store.setStyle('night-command');});
 expect(first.getAllByRole('radio',{name:'Night Command map style'})[0]!.props.accessibilityState.checked).toBe(true);expect(second.getAllByRole('radio',{name:'Night Command map style'})[0]!.props.accessibilityState.checked).toBe(true);
 expect(data.setItem).toHaveBeenCalledTimes(1);await act(async()=>complete());expect(data.setItem).toHaveBeenCalledTimes(2);expect(data.raw()).toBe(JSON.stringify({version:1,style:'night-command'}));
});
test('read failures block edits without overwriting saved data, retry restores original preference',async()=>{
 const raw=JSON.stringify({version:1,style:'night-command'}),data=storage(raw);data.getItem.mockRejectedValueOnce(new Error('read'));const store=createMapStylePreferenceStore(data),view=render(<Fixture store={store}/>);
 await waitFor(()=>expect(view.getByText('Could not load your map style. Retry before changing it.')).toBeTruthy());
 fireEvent.press(view.getByRole('radio',{name:'Coastal Atlas map style'}));expect(data.setItem).not.toHaveBeenCalled();expect(data.raw()).toBe(raw);
 fireEvent.press(view.getByRole('button',{name:'Retry map style preference'}));await waitFor(()=>expect(view.getByRole('radio',{name:'Night Command map style'}).props.accessibilityState.checked).toBe(true));
});
test('failed write preserves current view, reports unsaved state, retry persists it',async()=>{
 const data=storage(),store=createMapStylePreferenceStore(data),view=render(<Fixture store={store}/>);await act(async()=>{});data.setItem.mockRejectedValueOnce(new Error('write'));
 fireEvent.press(view.getByRole('radio',{name:'Night Command map style'}));await waitFor(()=>expect(view.getByText('Map style changed for now, but could not be saved. Retry to keep it.')).toBeTruthy());expect(store.getSnapshot().style).toBe('night-command');expect(data.raw()).toBeNull();
 fireEvent.press(view.getByRole('button',{name:'Retry map style preference'}));await waitFor(()=>expect(store.getSnapshot().error).toBeNull());expect(data.raw()).toBe(JSON.stringify({version:1,style:'night-command'}));
});
test('unmounting while read is pending is safe and stale reads cannot replace selections',async()=>{
 const data=storage();let finish!:(raw:string|null)=>void;data.getItem.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));const store=createMapStylePreferenceStore(data),view=render(<Fixture store={store}/>);
 await act(async()=>{});act(()=>store.setStyle('night-command'));expect(data.setItem).not.toHaveBeenCalled();view.unmount();await act(async()=>finish(JSON.stringify({version:1,style:'coastal-atlas'})));
 expect(store.getSnapshot().style).toBe('coastal-atlas');const next=render(<Fixture store={store}/>);fireEvent.press(next.getByRole('radio',{name:'Night Command map style'}));await act(async()=>{});expect(store.getSnapshot().style).toBe('night-command');
});

test('synchronous storage read failures are contained and retryable',async()=>{
 const data=storage(JSON.stringify({version:1,style:'night-command'}));data.getItem.mockImplementationOnce(()=>{throw new Error('adapter unavailable');});
 const store=createMapStylePreferenceStore(data),view=render(<Fixture store={store}/>);
 await waitFor(()=>expect(view.getByText('Could not load your map style. Retry before changing it.')).toBeTruthy());
 expect(data.setItem).not.toHaveBeenCalled();fireEvent.press(view.getByRole('button',{name:'Retry map style preference'}));
 await waitFor(()=>expect(view.getByRole('radio',{name:'Night Command map style'}).props.accessibilityState.checked).toBe(true));
});
