import React from 'react';
import {Platform,AppState} from 'react-native';
import {act,fireEvent,render,waitFor} from '@testing-library/react-native';
import {HostPanel} from './HostPanel';
import type {HostApi,HostStatus,PairingRequestSnapshot} from './client';
jest.mock('./HostQr',()=>({HostQr:()=>null}));
const ready:HostStatus={state:'hosting',available:true,serverName:'Family',serverId:`lgh_${'A'.repeat(43)}`,connection:{host:'192.168.1.20',port:8443,certificatePin:`sha256/${'A'.repeat(43)}=`}};
const pending:PairingRequestSnapshot={requestId:'11111111-1111-4111-8111-111111111111',displayName:'Guest',deviceLabel:'Tablet',comparisonCode:'123456',expiresAt:'2099-01-01T00:00:00.000Z'};
function harness(status:HostStatus=ready){
 const api={getStatus:jest.fn(async()=>status),start:jest.fn(async()=>ready),stop:jest.fn(async()=>({state:'stopped',available:true} as HostStatus)),listPairingRequests:jest.fn(async()=>[pending]),approvePairing:jest.fn(async()=>{}),rejectPairing:jest.fn(async()=>{}),issueLocalPairing:jest.fn(async()=>({pairingCode:'pair_secret',expiresAt:pending.expiresAt}))} satisfies HostApi;
 const onJoin=jest.fn(async()=>{});const view=render(<HostPanel api={api} onJoin={onJoin}/>);return {api,onJoin,view};
}
beforeEach(()=>{AppState.currentState='active';Object.defineProperty(Platform,'OS',{value:'android',configurable:true});});
test('hosting notice remains visible inside compact controls when notifications are denied',async()=>{
 const message='Notifications are off. Stop hosting in Game Hub or Android Active apps.';
 const first=harness({...ready,message});const api=first.api;first.view.unmount();
 const view=render(<HostPanel api={api} onJoin={async()=>{}} compact/>);await act(async()=>{});
 fireEvent.press(view.getByRole('button',{name:'Host controls · Hosting'}));
 expect(view.getByText(message)).toBeTruthy();
});
test('ordinary clients keep the full map without an idle host toolbar',async()=>{
 const first=harness({state:'stopped',available:true});const api=first.api;first.view.unmount();
 const view=render(<HostPanel api={api} onJoin={async()=>{}} compact/>);await act(async()=>{});
 expect(view.queryByTestId('android-host-controls')).toBeNull();
});
test('unavailable host is honest and never enables Start',async()=>{
 const {view,api}=harness({state:'unavailable',available:false,message:'Runtime not verified'});await act(async()=>{});
 fireEvent.press(view.getByRole('button',{name:'Host on this device…'}));expect(view.getByRole('button',{name:'Host on this device'})).toBeDisabled();
 expect(view.getAllByText('Runtime not verified').length).toBeGreaterThan(0);expect(api.start).not.toHaveBeenCalled();
});
test('stopped service starts only on explicit user action and stays separate from client joining',async()=>{
 const {view,api,onJoin}=harness({state:'stopped',available:true});await act(async()=>{});expect(api.start).not.toHaveBeenCalled();
 fireEvent.press(view.getByRole('button',{name:'Host on this device…'}));fireEvent.press(view.getByRole('button',{name:'Host on this device'}));await act(async()=>{});
 expect(api.start).toHaveBeenCalledWith({serverName:'Family Game Hub'});expect(onJoin).not.toHaveBeenCalled();
 expect(view.getByText('Hosting on this Android device')).toBeTruthy();
});
test('Stop requires warning confirmation; dismiss and unmount never stop service',async()=>{
 const {view,api}=harness();await act(async()=>{});fireEvent.press(view.getByRole('button',{name:'Manage this Android host'}));
 fireEvent.press(view.getByRole('button',{name:'Stop hosting…'}));expect(api.stop).not.toHaveBeenCalled();
 fireEvent.press(view.getByRole('button',{name:'Keep hosting'}));expect(api.stop).not.toHaveBeenCalled();
 fireEvent.press(view.getByRole('button',{name:'Stop hosting…'}));fireEvent.press(view.getByRole('button',{name:'Stop hosting and disconnect everyone'}));await act(async()=>{});expect(api.stop).toHaveBeenCalledTimes(1);
 view.unmount();expect(api.stop).toHaveBeenCalledTimes(1);
});
test('host joins through normal client path and does not display bootstrap credential',async()=>{
 const {view,api,onJoin}=harness();await act(async()=>{});fireEvent.press(view.getByRole('button',{name:'Manage this Android host'}));
 fireEvent.changeText(view.getByLabelText('Hosting player name'),'Parent');fireEvent.press(view.getByRole('button',{name:'Play or watch on this device'}));await act(async()=>{});
 expect(api.issueLocalPairing).toHaveBeenCalledWith({displayName:'Parent'});expect(onJoin).toHaveBeenCalledWith({connection:ready.connection,serverId:ready.serverId,pairingCode:'pair_secret',deviceLabel:'Hosting device'});
 expect(view.queryByText('pair_secret')).toBeNull();
});
test('approval requires matching device code and forwards complete snapshot',async()=>{
 const {view,api}=harness();await act(async()=>{});fireEvent.press(view.getByRole('button',{name:'Manage this Android host'}));
 const approve=view.getByRole('button',{name:'Approve Guest · Tablet'});expect(approve).toBeDisabled();
 fireEvent.changeText(view.getByLabelText('Code shown on Tablet'),'654321');expect(approve).toBeDisabled();
 fireEvent.changeText(view.getByLabelText('Code shown on Tablet'),'123456');fireEvent.press(approve);await act(async()=>{});
 expect(api.approvePairing).toHaveBeenCalledWith(pending);expect(view.queryByRole('button',{name:'Approve Guest · Tablet'})).toBeNull();
});
test('pending start failure does not invent a hosting state',async()=>{
 const {view,api}=harness({state:'stopped',available:true});api.start.mockRejectedValue(new Error('failed'));await act(async()=>{});
 fireEvent.press(view.getByRole('button',{name:'Host on this device…'}));fireEvent.press(view.getByRole('button',{name:'Host on this device'}));await waitFor(()=>expect(view.getByText(/That hosting action did not finish/)).toBeTruthy());
 expect(view.queryByText('Hosting on this Android device')).toBeNull();
});

test('unknown status disables join and approvals instead of pretending the host is healthy',async()=>{
 const {view,api}=harness();await act(async()=>{});fireEvent.press(view.getByRole('button',{name:'Manage this Android host'}));
 api.getStatus.mockRejectedValue(new Error('IPC lost'));fireEvent.press(view.getByRole('button',{name:'Refresh host status'}));await act(async()=>{});
 expect(view.getByText('Host status unknown — last seen hosting')).toBeTruthy();
 expect(view.getByRole('button',{name:'Play or watch on this device'})).toBeDisabled();
 expect(view.getByRole('button',{name:'Approve Guest · Tablet'})).toBeDisabled();
});
test('leaving while a local bootstrap is pending never joins later or stops the service',async()=>{
 const {view,api,onJoin}=harness();await act(async()=>{});fireEvent.press(view.getByRole('button',{name:'Manage this Android host'}));
 let resolve!:(value:{pairingCode:string;expiresAt:string})=>void;
 api.issueLocalPairing.mockImplementation(()=>new Promise(done=>{resolve=done;}));
 fireEvent.press(view.getByRole('button',{name:'Play or watch on this device'}));await act(async()=>{});view.unmount();
 await act(async()=>{resolve({pairingCode:'pair_late',expiresAt:pending.expiresAt});});
 expect(onJoin).not.toHaveBeenCalled();expect(api.stop).not.toHaveBeenCalled();
});

test('closing host controls while local pairing is pending cancels late navigation, not hosting',async()=>{
 const {view,api,onJoin}=harness();await act(async()=>{});fireEvent.press(view.getByRole('button',{name:'Manage this Android host'}));
 let resolve!:(value:{pairingCode:string;expiresAt:string})=>void;
 api.issueLocalPairing.mockImplementation(()=>new Promise(done=>{resolve=done;}));
 fireEvent.press(view.getByRole('button',{name:'Play or watch on this device'}));await act(async()=>{});
 fireEvent.press(view.getByRole('button',{name:'Close host controls'}));await act(async()=>{resolve({pairingCode:'pair_late',expiresAt:pending.expiresAt});});
 expect(onJoin).not.toHaveBeenCalled();expect(api.stop).not.toHaveBeenCalled();
});

test('foreground rejection shows a safe diagnostic without losing the stopped status',async()=>{
 const {view,api}=harness({state:'stopped',available:true});
 api.start.mockRejectedValue({code:'ERR_HOST_BACKGROUND',message:'private internal token'});await act(async()=>{});
 fireEvent.press(view.getByRole('button',{name:'Host on this device…'}));
 fireEvent.press(view.getByRole('button',{name:'Host on this device'}));
 await waitFor(()=>expect(view.getByText(/HOST_BACKGROUND/)).toBeTruthy());
 expect(view.queryByText(/private internal token/)).toBeNull();
 expect(view.queryByText('Hosting on this Android device')).toBeNull();
});
