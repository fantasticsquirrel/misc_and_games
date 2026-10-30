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
// Test-only throughput allowance for hundreds of loopback requests; production limits are unchanged.
const platform:HostPlatform={
 selectNetwork:selection=>ProductionNetworkPolicy.create(selection,{'wifi-test':[{address:'192.168.50.2',netmask:'255.255.255.0',family:'IPv4',mac:'00:00:00:00:00:00',internal:false,cidr:'192.168.50.2/24'}]}),
 createTransport:options=>new LoopbackTlsTransport({...options,rateLimitPerMinute:10000,allowedOrigin:'https://192.168.50.2:8443'}),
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

test('Android-host commander setup is authoritative, spectator-safe and survives restart',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'lgh-commanders-'));let saved:HostIdentity|undefined;
 const host=new AndroidHostController(dir,async identity=>{saved=identity;},platform);
 t.after(async()=>{await host.close();await rm(dir,{recursive:true,force:true});});
 const start=async()=>await call(host,'start',{network,serverName:'Commander host',identity:saved??null}) as HostStatus;
 let status=await start();const clients:LanMultiplayerClient[]=[];
 const create=()=>{const client=new LanMultiplayerClient(connection=>new TlsClient(connection.port,saved!),createMemoryVault(),undefined,60_000);clients.push(client);return client;};
 t.after(()=>clients.forEach(c=>c.changeServer()));
 const first=create(),second=create(),viewer=create();
 for(const [client,name] of [[first,'First'],[second,'Second'],[viewer,'Viewer']] as const){
  const code=await call(host,'issueLocalPairing',{displayName:name}) as {pairingCode:string};
  await client.connect(status.connection!,'capture-globe.conquest.v1',code.pairingCode,name,status.serverId);
 }
 await first.createRoom({mapId:'earth-classic-v1',customRules:{commanders:true}});
 const roomCode=first.getSnapshot().roomCode!;
 await second.joinRoom(roomCode);await viewer.watchRoom(roomCode);
 await first.claimSeat(0);await second.claimSeat(1);await first.setReady(true);await second.setReady(true);await first.startMatch();
 const matchId=first.getSnapshot().match!.matchId;
 await second.openMatch(matchId);await viewer.openMatch(matchId);
 let match=first.getSnapshot().match!;
 assert.equal((match.state as any).phase,'commander-setup');
 assert.deepEqual((match.state as any).customRules,{commanders:true});
 const state=match.state as any;
 const owns=(actor:string)=>Object.keys(state.territories).filter(id=>state.territories[id].owner===actor);
 const a=owns('seat_1'),b=owns('seat_2');
 await viewer.sendAction({type:'place-commander',territoryId:a[0]!});assert.equal(viewer.getSnapshot().match!.revision,0);
 await first.sendAction({type:'place-commander',territoryId:a[0]!});
 assert.equal(((first.getSnapshot().match!.state as any).territories as any)[a[0]!].commander,true);
 const revision=first.getSnapshot().match!.revision;
 await first.sendAction({type:'place-commander',territoryId:a[0]!});
 assert.match(first.getSnapshot().notice??'',/refused/);
 assert.equal(first.getSnapshot().pending,null);
 assert.equal(first.getSnapshot().match!.revision,revision);
 await first.sendAction({type:'place-commander',territoryId:a[1]!});
 await second.openMatch(matchId);await second.sendAction({type:'place-commander',territoryId:b[0]!});
 for(const client of clients)client.pause();await call(host,'stop');status=await start();
 await second.connect(status.connection!,'capture-globe.conquest.v1',undefined,'Second',status.serverId);await second.openMatch(matchId);
 assert.equal((second.getSnapshot().match!.state as any).phase,'commander-setup');
 assert.equal((second.getSnapshot().match!.state as any).commanderPlacementRemaining,1);
 await second.sendAction({type:'place-commander',territoryId:b[1]!});
 match=second.getSnapshot().match!;assert.equal((match.state as any).phase,'trade');
 assert.equal(Object.values((match.state as any).territories as any).filter((x:any)=>x.commander).length,4);
 await viewer.connect(status.connection!,'capture-globe.conquest.v1',undefined,'Viewer',status.serverId);await viewer.openMatch(matchId);
 assert.deepEqual((viewer.getSnapshot().match!.state as any).customRules,{commanders:true});
 assert.deepEqual(viewer.getSnapshot().match!.availableActions,[]);
});

test('Classic drafting and reinforcement persist through host restart before commander placement',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'lgh-classic-'));let saved:HostIdentity|undefined;
 const host=new AndroidHostController(dir,async identity=>{saved=identity;},platform);
 t.after(async()=>{await host.close();await rm(dir,{recursive:true,force:true});});
 const start=async()=>await call(host,'start',{network,serverName:'Classic host',identity:saved??null}) as HostStatus;
 let status=await start();const clients:LanMultiplayerClient[]=[];
 const create=()=>{const c=new LanMultiplayerClient(connection=>new TlsClient(connection.port,saved!),createMemoryVault(),undefined,60_000);clients.push(c);return c;};
 t.after(()=>clients.forEach(c=>c.changeServer()));
 const first=create(),second=create(),viewer=create();
 for(const [client,name] of [[first,'First'],[second,'Second'],[viewer,'Viewer']] as const){const code=await call(host,'issueLocalPairing',{displayName:name}) as {pairingCode:string};await client.connect(status.connection!,'capture-globe.conquest.v1',code.pairingCode,name,status.serverId);}
 await first.createRoom({mapId:'earth-classic-v1',customRules:{commanders:true,classicSetup:true}});
 await second.joinRoom(first.getSnapshot().roomCode!);await viewer.watchRoom(first.getSnapshot().roomCode!);
 await first.claimSeat(0);await second.claimSeat(1);await first.setReady(true);await second.setReady(true);await first.startMatch();
 const matchId=first.getSnapshot().match!.matchId;await second.openMatch(matchId);await viewer.openMatch(matchId);
 let state=first.getSnapshot().match!.state as any;const starter=state.turnActorId;
 assert.equal(state.phase,'setup-claim');assert.equal(Object.values(state.territories).filter((x:any)=>x.owner==='unclaimed'&&x.troops===0).length,42);
 assert(!first.getSnapshot().match!.controls.available.includes('resign'));
 let actions=0;
 while(['setup-claim','setup-reinforce','commander-setup'].includes(state.phase)){
  assert(actions<90,'setup terminates with original fixed budgets');
  const actor=state.turnActorId==='seat_1'?first:second;await actor.openMatch(matchId);
  const hint=actor.getSnapshot().match!.availableActions[0] as any;
  assert(['claim-territory','reinforce-start','place-commander'].includes(hint.type));
  await actor.sendAction({type:hint.type,territoryId:hint.territoryIds[0]});actions++;
  state=actor.getSnapshot().match!.state as any;
  if(actions===1||actions===43){
   const before=JSON.stringify(state);for(const c of clients)c.pause();await call(host,'stop');status=await start();
   for(const [c,name] of [[first,'First'],[second,'Second'],[viewer,'Viewer']] as const){await c.connect(status.connection!,'capture-globe.conquest.v1',undefined,name,status.serverId);await c.openMatch(matchId);}
   assert.equal(JSON.stringify(first.getSnapshot().match!.state),before);state=first.getSnapshot().match!.state as any;
  }
 }
 assert.equal(actions,84);assert.equal(state.phase,'trade');assert.equal(state.turnActorId,starter);assert.equal(state.turnNumber,1);
 for(const actor of ['seat_1','seat_2'])assert.equal(Object.values(state.territories).filter((x:any)=>x.owner===actor).reduce<number>((n,x:any)=>n+x.troops,0),40);
 assert.equal(Object.values(state.territories).filter((x:any)=>x.commander).length,4);
 await viewer.openMatch(matchId);assert.deepEqual(viewer.getSnapshot().match!.availableActions,[]);
 assert.deepEqual((viewer.getSnapshot().match!.state as any).customRules,{commanders:true,classicSetup:true});
});
