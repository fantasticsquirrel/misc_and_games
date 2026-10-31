import React from 'react';
import {act, fireEvent, render, waitFor} from '@testing-library/react-native';
import {AppState, Platform, type AppStateStatus} from 'react-native';
import {LanMultiplayerClient, createMemoryVault, type RequestTransport} from '@little-game-hub/multiplayer-client';
import {loadServerProfiles, saveServerProfile} from './credentials';
import {LocalNetworkScreen} from './LocalNetworkScreen';

jest.mock('./credentials',()=>({loadServerProfiles:jest.fn(async()=>[]),saveServerProfile:jest.fn(async()=>{}),serverProfileKey:(profile:any)=>`${profile.serverId}|${profile.connection.certificatePin}`}));
jest.mock('expo-camera',()=>({CameraView:(props:any)=>{const {View}=require('react-native');return <View {...props}/>;},useCameraPermissions:()=>[{granted:true,canAskAgain:true},jest.fn()]}));
const originalPlatform = Platform.OS;
const PIN=`sha256/${'A'.repeat(43)}=`, CODE=`pair_${'A'.repeat(43)}`, PLAYER='11111111-1111-4111-8111-111111111111';
const identity={protocolVersion:3 as const,serverId:`lgh_${'B'.repeat(43)}`,serverName:'Home computer',certificatePin:PIN,games:[{gameId:'chess.casual.v1',moduleVersion:'1.0.0',rulesVersion:'casual-1',stateSchemaVersion:'1',playerCount:{min:2,max:2},spectatorPolicy:'allowed',clientCapabilities:['square-board','chess-casual-v1']}]};
const credentials={deviceCredential:`dev_${'D'.repeat(43)}`,sessionToken:`sess_${'S'.repeat(43)}`,sessionExpiresAt:new Date(Date.now()+60_000).toISOString(),playerId:PLAYER,displayName:'Alex'};
const qr=()=> 'LGHPAIR1:'+JSON.stringify({host:'192.168.1.10',port:8443,certificatePin:PIN,pairingCode:CODE,expiresAt:new Date(Date.now()+300_000).toISOString()});
function harness(){
  const request=jest.fn(async(input:Parameters<RequestTransport['request']>[0])=>{
    if(input.path==='/v1/server')return{status:200,body:identity};
    if(input.path==='/v1/pairings/redeem'||input.path==='/v1/sessions/resume')return{status:201,body:credentials};
    if(input.path==='/v1/rooms')return{status:200,body:{rooms:[]}};
    if(input.path==='/v1/matches')return{status:200,body:{matches:[]}};
    throw Error('unexpected request');
  });
  const transport=jest.fn(()=>({request,cancelAll(){}})),vault=createMemoryVault(),client=new LanMultiplayerClient(transport,vault);
  const view=render(<LocalNetworkScreen client={client} gameId="chess.casual.v1" onClose={jest.fn()}/>);
  return{view,request,transport,client,vault};
}
beforeEach(()=>{Platform.OS='android';AppState.currentState='active';(loadServerProfiles as jest.Mock).mockResolvedValue([]);});
afterEach(()=>{Platform.OS=originalPlatform;jest.restoreAllMocks();});

test('QR connects only on explicit confirmation and sends its strong code over the existing POST transport',async()=>{
  const h=harness();await act(async()=>{});expect(h.view.queryByTestId('pairing-camera')).toBeNull();expect(h.transport).not.toHaveBeenCalled();
  fireEvent.press(h.view.getByRole('button',{name:'Scan host QR code'}));fireEvent(h.view.getByTestId('pairing-camera'),'onBarcodeScanned',{data:qr()});
  expect(h.transport).not.toHaveBeenCalled();expect(h.request).not.toHaveBeenCalled();
  fireEvent.changeText(h.view.getByLabelText('Device name for QR pairing'),'My tablet');fireEvent.press(h.view.getByRole('button',{name:'Link this device'}));
  await waitFor(()=>expect(h.view.getByTestId('lan-home')).toBeTruthy());
  expect(h.transport).toHaveBeenCalledWith({host:'192.168.1.10',port:8443,certificatePin:PIN});
  const redemption=h.request.mock.calls.find(([input])=>input.path==='/v1/pairings/redeem')?.[0];expect(redemption?.body).toEqual({pairingCode:CODE,deviceLabel:'My tablet'});
  expect(JSON.stringify((saveServerProfile as jest.Mock).mock.calls)).not.toContain(CODE);expect(JSON.stringify(h.view.toJSON())).not.toContain(CODE);
  expect(h.view.queryByTestId('pairing-camera')).toBeNull();h.view.unmount();h.client.changeServer();
});
test('Cancel keeps manual entry usable without importing or redeeming the pending credential',async()=>{
  const h=harness();await act(async()=>{});fireEvent.press(h.view.getByRole('button',{name:'Scan host QR code'}));fireEvent(h.view.getByTestId('pairing-camera'),'onBarcodeScanned',{data:qr()});
  fireEvent.press(h.view.getByRole('button',{name:'Cancel scan'}));fireEvent.press(h.view.getByRole('button',{name:'Enter connection details manually'}));expect(h.view.getByLabelText('Private IPv4 address').props.value).toBe('');expect(h.view.getByLabelText('One-time pairing code (optional)').props.value).toBe('');expect(h.transport).not.toHaveBeenCalled();
  fireEvent.changeText(h.view.getByLabelText('Private IPv4 address'),'192.168.1.10');fireEvent.changeText(h.view.getByLabelText('Certificate identity (SHA-256 PIN)'),PIN);
  fireEvent.press(h.view.getByRole('button',{name:'Connect securely'}));await waitFor(()=>expect(h.view.getByTestId('lan-pairing-required')).toBeTruthy());
  expect(h.request.mock.calls.some(([input])=>input.path==='/v1/pairings/redeem')).toBe(false);h.view.unmount();h.client.changeServer();
});
test('QR for a known certificate still enforces its previously saved server identity before any redemption',async()=>{
  (loadServerProfiles as jest.Mock).mockResolvedValue([{connection:{host:'192.168.1.20',port:8443,certificatePin:PIN},serverId:`lgh_${'C'.repeat(43)}`,serverName:'Trusted old address',displayName:'Alex'}]);
  const h=harness();fireEvent.press(h.view.getByRole('button',{name:'Enter connection details manually'}));await waitFor(()=>expect(h.view.getByLabelText('Private IPv4 address').props.value).toBe('192.168.1.20'));
  fireEvent.press(h.view.getByRole('button',{name:'Scan host QR code'}));fireEvent(h.view.getByTestId('pairing-camera'),'onBarcodeScanned',{data:qr()});fireEvent.press(h.view.getByRole('button',{name:'Link this device'}));
  await waitFor(()=>expect(h.view.getByText(/different server identity/)).toBeTruthy());expect(h.request.mock.calls.some(([input])=>input.path==='/v1/pairings/redeem')).toBe(false);h.view.unmount();h.client.changeServer();
});
test('background closes camera and clears even a manually typed pairing code',async()=>{
  const listeners:Array<(state:AppStateStatus)=>void>=[];jest.spyOn(AppState,'addEventListener').mockImplementation((_,listener)=>{listeners.push(listener);return{remove:jest.fn()};});
  const h=harness();await act(async()=>{});fireEvent.press(h.view.getByRole('button',{name:'Enter connection details manually'}));fireEvent.changeText(h.view.getByLabelText('One-time pairing code (optional)'),CODE);fireEvent.press(h.view.getByRole('button',{name:'Scan host QR code'}));
  act(()=>{AppState.currentState='background';listeners.forEach(listener=>listener('background'));});
  expect(h.view.queryByTestId('pairing-camera')).toBeNull();expect(h.view.getByLabelText('One-time pairing code (optional)').props.value).toBe('');expect(h.transport).not.toHaveBeenCalled();h.view.unmount();h.client.changeServer();
});
