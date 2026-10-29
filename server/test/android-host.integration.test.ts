import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { request as httpsRequest } from 'node:https';
import { checkServerIdentity } from 'node:tls';
import { createHash, X509Certificate } from 'node:crypto';
import { LanMultiplayerClient,createMemoryVault,type RequestTransport,type TransportResponse } from '@little-game-hub/multiplayer-client';
import { AndroidHostController,type HostPlatform,type HostStatus } from '../src/android-host/controller.js';
import { type HostIdentity } from '../src/android-host/identity.js';
import { ProductionNetworkPolicy } from '../src/network-policy.js';
import { LoopbackTlsTransport } from '../src/transport.js';

const network={interfaceName:'wifi-test',bindAddress:'192.168.50.2',allowedSubnet:'192.168.50.0/24'};
const platform:HostPlatform={
 selectNetwork:selection=>ProductionNetworkPolicy.create(selection,{'wifi-test':[{address:'192.168.50.2',netmask:'255.255.255.0',family:'IPv4',mac:'00:00:00:00:00:00',internal:false,cidr:'192.168.50.2/24'}]}),
 createTransport:options=>new LoopbackTlsTransport({...options,allowedOrigin:'https://192.168.50.2:8443'}),
};
let id=0;
const call=(host:AndroidHostController,op:string,payload:Record<string,unknown>={})=>host.request({id:`test-${++id}`,op,payload});
class TlsClient implements RequestTransport {
 readonly pending=new Set<ReturnType<typeof httpsRequest>>();
 constructor(readonly port:number,readonly identity:HostIdentity){}
 request(input:Parameters<RequestTransport['request']>[0]):Promise<TransportResponse>{
  return new Promise((resolve,reject)=>{
   const body=input.body===undefined?null:Buffer.from(JSON.stringify(input.body));
   const req=httpsRequest({hostname:'127.0.0.1',port:this.port,path:input.path,method:input.method,ca:this.identity.tlsCertPem,
    checkServerIdentity:(_host,cert)=>{const pinned=new X509Certificate(this.identity.tlsCertPem);const actual=new X509Certificate(cert.raw);if(!createHash('sha256').update(actual.publicKey.export({type:'spki',format:'der'})).digest().equals(createHash('sha256').update(pinned.publicKey.export({type:'spki',format:'der'})).digest()))return new Error('Wrong pin');return checkServerIdentity(network.bindAddress,cert);},
    headers:{...(input.token?{Authorization:`Bearer ${input.token}`} : {}),...(body?{'Content-Type':'application/json','Content-Length':body.length}:{})}},res=>{
     const chunks:Buffer[]=[];res.on('data',c=>chunks.push(Buffer.from(c)));res.on('end',()=>{this.pending.delete(req);try{resolve({status:res.statusCode!,body:JSON.parse(Buffer.concat(chunks).toString())});}catch(e){reject(e);}});
    });this.pending.add(req);req.once('error',e=>{this.pending.delete(req);reject(e);});req.end(body);
  });
 }
 cancelAll(){for(const req of this.pending)req.destroy();this.pending.clear();}
}

test('Android controller uses real HTTPS protocol, chess authority, host player/viewer and durable restart',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'lgh-android-host-test-'));let saved:HostIdentity|undefined;let saves=0;
 const host=new AndroidHostController(dir,async identity=>{saved=identity;saves++;},platform);
 t.after(async()=>{await host.close();await rm(dir,{recursive:true,force:true});});
 const start=async()=>await call(host,'start',{network,serverName:'Android test',identity:saved??null}) as HostStatus;
 let status=await start();assert.equal(status.state,'hosting');assert.equal(saves,1);
 const clients:LanMultiplayerClient[]=[];
 const create=()=>{const client=new LanMultiplayerClient(connection=>new TlsClient(connection.port,saved!),createMemoryVault(),undefined,60_000);clients.push(client);return client;};
 t.after(()=>clients.forEach(c=>c.changeServer()));
 const local=create(),guest=create(),viewer=create();
 for(const [client,name] of [[local,'Host'],[guest,'Guest'],[viewer,'Viewer']] as const){
  const code=await call(host,'issueLocalPairing',{displayName:name}) as {pairingCode:string};
  await client.connect(status.connection!,'chess.casual.v1',code.pairingCode,`${name} test`,status.serverId);
  assert.equal(client.getSnapshot().stage,'home');
 }
 await local.createRoom();const roomCode=local.getSnapshot().roomCode!;
 await guest.joinRoom(roomCode);await viewer.watchRoom(roomCode);
 await local.claimSeat(0);await guest.claimSeat(1);await local.setReady(true);await guest.setReady(true);await local.startMatch();
 const matchId=local.getSnapshot().match!.matchId;
 await viewer.openMatch(matchId);assert.equal(viewer.getSnapshot().match!.viewer.kind,'spectator');
 await viewer.sendAction({type:'move',from:'e2',to:'e4'});
 assert.equal(viewer.getSnapshot().match!.revision,0); // Client refuses spectator action without issuing a move.
 await local.sendAction({type:'move',from:'e2',to:'e4'});assert.equal(local.getSnapshot().match!.revision,1);
 const playerId=local.getSnapshot().identity!.playerId;const oldPin=status.connection!.certificatePin;
 for(const client of clients)client.pause();
 await call(host,'stop');status=await start();assert.equal(status.connection!.certificatePin,oldPin);
 await local.connect(status.connection!,'chess.casual.v1',undefined,'Host test',status.serverId);
 assert.equal(local.getSnapshot().identity!.playerId,playerId);await local.openMatch(matchId);assert.equal(local.getSnapshot().match!.revision,1);
});

test('identity persistence failure never creates a listener; missing identity cannot adopt existing database',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'lgh-host-persistence-test-'));let listeners=0;
 const isolated={...platform,createTransport:(options:Parameters<HostPlatform['createTransport']>[0])=>{listeners++;return platform.createTransport(options);}};
 const host=new AndroidHostController(dir,async()=>{throw new Error('Simulated Keystore failure');},isolated);
 await assert.rejects(call(host,'start',{network,serverName:'Test',identity:null}));assert.equal(listeners,0);await host.close();
 let saved:HostIdentity|undefined;const valid=new AndroidHostController(dir,async v=>{saved=v;},isolated);
 await call(valid,'start',{network,serverName:'Test',identity:null});await call(valid,'stop');
 await assert.rejects(call(valid,'start',{network,serverName:'Test',identity:null}),/identity is missing/);assert.ok(saved);
 await valid.close();await rm(dir,{recursive:true,force:true});
});

test('public QR guest approval uses exact host snapshot over real HTTPS and survives restart',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'lgh-host-approval-test-'));let saved:HostIdentity|undefined;
 const host=new AndroidHostController(dir,async identity=>{saved=identity;},platform);
 const status=await call(host,'start',{network,serverName:'Approval test',identity:null}) as HostStatus;
 const vault=createMemoryVault();
 const guest=new LanMultiplayerClient(connection=>new TlsClient(connection.port,saved!),vault,undefined,2000);
 t.after(async()=>{guest.changeServer();await host.close();await rm(dir,{recursive:true,force:true});});
 await guest.connect(status.connection!,'checkers.american.v1',undefined,'Guest phone',status.serverId);
 assert.equal(guest.getSnapshot().stage,'pairing-required');
 await guest.requestPairingApproval('Visitor','Guest phone');
 const listed=await call(host,'listPairingRequests') as {requests:Array<Record<string,unknown>>};
 assert.equal(listed.requests.length,1);const snapshot=listed.requests[0]!;
 assert.equal(snapshot.comparisonCode,guest.getSnapshot().pairingRequest!.comparisonCode);
 await assert.rejects(call(host,'approvePairing',{...snapshot,deviceLabel:'Not the same device'}));
 assert.equal(guest.getSnapshot().identity,null);
 await call(host,'approvePairing',snapshot);
 const deadline=Date.now()+8000;
 while(guest.getSnapshot().stage==='pairing-pending'&&Date.now()<deadline)await new Promise(resolve=>setTimeout(resolve,25));
 assert.equal(guest.getSnapshot().stage,'home');
 assert.equal(guest.getSnapshot().identity!.displayName,'Visitor');
 const playerId=guest.getSnapshot().identity!.playerId;
 guest.pause();await call(host,'stop');
 const restarted=await call(host,'start',{network,serverName:'Approval test',identity:saved}) as HostStatus;
 await guest.connect(restarted.connection!,'checkers.american.v1',undefined,'Guest phone',restarted.serverId);
 assert.equal(guest.getSnapshot().identity!.playerId,playerId);
 assert.equal((await call(host,'listPairingRequests') as {requests:unknown[]}).requests.length,0);
});
