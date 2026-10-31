import React from 'react';
import {act,cleanup,fireEvent,render} from '@testing-library/react-native';
import {Platform,StyleSheet,BackHandler,Switch} from 'react-native';
import type {ClientSnapshot,LanMultiplayerClient} from '@little-game-hub/multiplayer-client';
import {LocalNetworkScreen} from './LocalNetworkScreen';
import {useMultiplayer} from './useMultiplayer';
import {loadServerProfiles} from './credentials';
import {HostPanel} from '../hosting/HostPanel';
jest.mock('./useMultiplayer',()=>({useMultiplayer:jest.fn()}));
jest.mock('./credentials',()=>({loadServerProfiles:jest.fn(async()=>[]),saveServerProfile:jest.fn(async()=>{}),serverProfileKey:(p:any)=>p.serverId}));
jest.mock('../hosting/HostPanel',()=>({HostPanel:jest.fn(()=>null)}));
const originalOS=Platform.OS;
beforeEach(()=>{Platform.OS='android';(loadServerProfiles as jest.Mock).mockResolvedValue([]);});
afterEach(()=>{cleanup();Platform.OS=originalOS;jest.clearAllMocks();jest.restoreAllMocks();});
function harness(stage:ClientSnapshot['stage']='setup',initialIntent:'host'|'join'='join'){
 let snapshot:ClientSnapshot={stage,connectivity:stage==='home'?'connected':'offline',connection:null,gameId:'capture-globe.conquest.v1',server:null,identity:{playerId:'player',displayName:'Alex'},matches:[],matchesNextCursor:null,rooms:[],roomsNextCursor:null,room:null,roomCode:null,match:null,pairingRequest:null,pending:null,notice:null,error:null};
 (useMultiplayer as jest.Mock).mockImplementation(()=>snapshot);
 const methods={getSnapshot:()=>snapshot,selectGame:jest.fn(async()=>{}),changeServer:jest.fn(),leaveScreen:jest.fn(),connect:jest.fn(async()=>{}),createRoom:jest.fn(async()=>{}),joinRoom:jest.fn(async()=>{}),watchRoom:jest.fn(async()=>{}),refreshMatches:jest.fn(async()=>{})};
 const onClose=jest.fn(),client=methods as unknown as LanMultiplayerClient;
 const component=()=> <LocalNetworkScreen initialIntent={initialIntent} client={client} gameId="capture-globe.conquest.v1" onClose={onClose}/>;
 const view=render(component());return{view,methods,onClose,set:(change:Partial<ClientSnapshot>)=>{snapshot={...snapshot,...change};view.rerender(component());}};
}
test('Host intent is separate from connection form and does not start or connect implicitly',async()=>{
 const h=harness('setup','host');await act(async()=>{});
 expect(h.view.getByRole('header',{name:'Choose where to host'})).toBeTruthy();
 expect(h.view.queryByLabelText('Private IPv4 address')).toBeNull();
 expect(h.methods.connect).not.toHaveBeenCalled();
 fireEvent.press(h.view.getByRole('button',{name:'Use an existing server'}));
 expect(h.view.getByRole('header',{name:'Connect to an existing host'})).toBeTruthy();
 fireEvent.press(h.view.getByRole('button',{name:'Enter connection details manually'}));
 fireEvent.changeText(h.view.getByLabelText('Private IPv4 address'),'192.168.1.42');
 fireEvent.press(h.view.getByRole('tab',{name:'Join a game'}));
 expect(h.view.getByLabelText('Private IPv4 address').props.value).toBe('192.168.1.42');
 expect(h.view.queryByRole('header',{name:'Choose where to host'})).toBeNull();
 for(const tab of h.view.getAllByRole('tab'))expect(StyleSheet.flatten(tab.props.style).minHeight).toBe(48);
 expect(h.methods.connect).not.toHaveBeenCalled();
});
test('Android Back from existing-server host setup returns to host choice, then exits without stopping',async()=>{
 const callbacks:((...args:any[])=>any)[]=[];
 jest.spyOn(BackHandler,'addEventListener').mockImplementation((_,fn)=>{callbacks.push(fn);return{remove:jest.fn()};});
 const h=harness('setup','host');await act(async()=>{});
 fireEvent.press(h.view.getByRole('button',{name:'Use an existing server'}));
 act(()=>{callbacks.at(-1)!();});expect(h.view.queryByRole('header',{name:'Connect to an existing host'})).toBeNull();expect(h.onClose).not.toHaveBeenCalled();
 act(()=>{callbacks.at(-1)!();});expect(h.onClose).toHaveBeenCalledTimes(1);expect(h.methods.leaveScreen).toHaveBeenCalledTimes(1);
});
test('connected home separates create, join and resume while retaining rule and raw-code drafts',async()=>{
 const h=harness('home');await act(async()=>{});
 expect(h.view.getByLabelText('Room code')).toBeTruthy();expect(h.view.queryByRole('button',{name:'Create Capture the Globe room'})).toBeNull();
 fireEvent.changeText(h.view.getByLabelText('Room code'),'ab2c');
 fireEvent.press(h.view.getByRole('tab',{name:'Create room'}));
 expect(h.view.queryByLabelText('Room code')).toBeNull();
 fireEvent.press(h.view.getByRole('button',{name:'Shattered Reaches'}));
 act(()=>h.view.UNSAFE_getAllByType(Switch).find(node=>node.props.accessibilityLabel==='Commanders')!.props.onValueChange(true));
 fireEvent.press(h.view.getByRole('tab',{name:'Resume'}));
 expect(h.view.getByRole('header',{name:'Resume rooms'})).toBeTruthy();expect(h.view.queryByRole('button',{name:'Create Capture the Globe room'})).toBeNull();
 fireEvent.press(h.view.getByRole('tab',{name:'Join or watch'}));expect(h.view.getByLabelText('Room code').props.value).toBe('ab2c');
 fireEvent.press(h.view.getByRole('tab',{name:'Create room'}));expect(h.view.getByRole('button',{name:'✓ Shattered Reaches'})).toBeTruthy();expect(h.view.UNSAFE_getAllByType(Switch).find(node=>node.props.accessibilityLabel==='Commanders')!.props.value).toBe(true);
 expect(h.methods.createRoom).not.toHaveBeenCalled();expect(h.methods.joinRoom).not.toHaveBeenCalled();expect(h.methods.watchRoom).not.toHaveBeenCalled();
});
test('saved server is named; enter another server expands editable details without connecting',async()=>{
 (loadServerProfiles as jest.Mock).mockResolvedValue([{serverId:'server',serverName:'Family',displayName:'Alex',connection:{host:'192.168.1.2',port:8443,certificatePin:'sha256/pin'}}]);
 const h=harness();await act(async()=>{});
 expect(h.view.getByText('Selected server · 192.168.1.2:8443')).toBeTruthy();
 expect(h.view.queryByLabelText('Private IPv4 address')).toBeNull();
 fireEvent.press(h.view.getByRole('button',{name:'Enter another server'}));expect(h.view.getByLabelText('Private IPv4 address').props.value).toBe('');
 expect(h.view.getByRole('button',{name:'Connect securely'})).toBeTruthy();expect(h.methods.connect).not.toHaveBeenCalled();
});
test('connected host controls cannot bootstrap into another server and create is disabled offline',async()=>{
 const h=harness('home','host');await act(async()=>{});
 expect((HostPanel as jest.Mock).mock.calls.at(-1)![0].canJoin).toBe(false);
 h.set({connectivity:'offline'});expect(h.view.getByRole('button',{name:'Create Capture the Globe room'})).toBeDisabled();
});

test('paused home offers explicit resume and does not silently submit room-code actions',async()=>{
 const h=harness('home');await act(async()=>{});fireEvent.changeText(h.view.getByLabelText('Room code'),'AB2C');h.set({connectivity:'paused'});
 expect(h.view.getByRole('button',{name:'Resume network updates'})).toBeTruthy();expect(h.view.getByRole('button',{name:'Join room'})).toBeDisabled();expect(h.view.getByRole('button',{name:'Watch room'})).toBeDisabled();expect(h.view.getByLabelText('Room code').props.value).toBe('AB2C');
});
