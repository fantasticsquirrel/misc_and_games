jest.mock('../../modules/expo-lan-host/src',()=>({__esModule:true,default:{capability:jest.fn(),request:jest.fn()}}));
import NativeHost from '../../modules/expo-lan-host/src';
import {hostApi,parseHostStatus,parsePairingSnapshot,publicHostQr} from './client';
const native=NativeHost as unknown as {capability:jest.Mock;request:jest.Mock};
const pin=`sha256/${'A'.repeat(43)}=`;
const ready={state:'hosting',available:true,serverName:'Family',serverId:`lgh_${'A'.repeat(43)}`,connection:{host:'192.168.1.20',port:8443,certificatePin:pin}} as const;
beforeEach(()=>{native.capability.mockReturnValue({available:true,reason:''});native.request.mockReset();});
test('unreviewed runtime cannot advertise hosting or accept mutation requests',async()=>{
 native.capability.mockReturnValue({available:false,reason:'Unverified'});
 expect(await hostApi.getStatus()).toMatchObject({state:'unavailable',available:false});
 await expect(hostApi.start({serverName:'Family'})).rejects.toThrow(/not available/);expect(native.request).not.toHaveBeenCalled();
});
test('request envelope must match request identity and report success',async()=>{
 native.request.mockImplementation(async(id)=>JSON.stringify({id,ok:true,result:ready}));
 expect(await hostApi.getStatus()).toEqual(ready);
 native.request.mockResolvedValue(JSON.stringify({id:'wrong',ok:true,result:ready}));await expect(hostApi.getStatus()).rejects.toThrow();
 native.request.mockImplementation(async(id)=>JSON.stringify({id,ok:false,error:{message:'secret private internal'}}));await expect(hostApi.getStatus()).rejects.not.toThrow('secret');
});
test('hosting status is fail-closed for malformed public identity or missing fields',()=>{
 expect(parseHostStatus(ready)).toEqual(ready);
 for(const value of [{...ready,available:false},{...ready,serverId:'lgh_wrong'},{...ready,connection:{...ready.connection,host:'8.8.8.8'}},{...ready,serverName:undefined},{state:'running',available:true}])expect(()=>parseHostStatus(value)).toThrow();
 expect(publicHostQr(ready)).toBe(`LGHSERVER1:${JSON.stringify({...ready.connection,serverId:ready.serverId})}`);
 expect(publicHostQr(ready)).not.toMatch(/pair_|sess_|dev_/);
});
test('approval forwards exact immutable snapshot, without substituting latest values',async()=>{
 const snapshot={requestId:'11111111-1111-4111-8111-111111111111',displayName:'Guest',deviceLabel:'Tablet',comparisonCode:'123456',expiresAt:'2026-10-29T19:00:00.000Z'};
 native.request.mockImplementation(async(id)=>JSON.stringify({id,ok:true,result:{requestId:snapshot.requestId,status:'approved'}}));
 await hostApi.approvePairing(snapshot);expect(JSON.parse(native.request.mock.calls[0]![2])).toEqual(snapshot);
 expect(()=>parsePairingSnapshot({...snapshot,requestProof:'not public'})).toThrow();
 expect(()=>parsePairingSnapshot({...snapshot,comparisonCode:'123'})).toThrow();
});
