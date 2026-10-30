import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { captureGlobeGameModule } from '@little-game-hub/game-capture-globe';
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


test('Tactical defender response is private, authorized, persisted and single-use over real HTTPS',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'lgh-tactical-'));let saved:HostIdentity|undefined;
 const host=new AndroidHostController(dir,async identity=>{saved=identity;},platform);
 t.after(async()=>{await host.close();await rm(dir,{recursive:true,force:true});});
 const start=async()=>await call(host,'start',{network,serverName:'Tactical host',identity:saved??null}) as HostStatus;
 let status=await start();const clients:LanMultiplayerClient[]=[];
 const create=()=>{const c=new LanMultiplayerClient(connection=>new TlsClient(connection.port,saved!),createMemoryVault(),undefined,60_000);clients.push(c);return c;};
 t.after(()=>clients.forEach(c=>c.changeServer()));
 const first=create(),second=create(),viewer=create();
 for(const [c,name] of [[first,'First'],[second,'Second'],[viewer,'Viewer']] as const){const code=await call(host,'issueLocalPairing',{displayName:name}) as {pairingCode:string};await c.connect(status.connection!,'capture-globe.conquest.v1',code.pairingCode,name,status.serverId);}
 await first.createRoom({mapId:'earth-classic-v1',customRules:{commanders:false,tacticalDeck:true}});
 await second.joinRoom(first.getSnapshot().roomCode!);await viewer.watchRoom(first.getSnapshot().roomCode!);
 await first.claimSeat(0);await second.claimSeat(1);await first.setReady(true);await second.setReady(true);await first.startMatch();
 const matchId=first.getSnapshot().match!.matchId;
 // Isolated fixture injection only while stopped: emulate cards earned through completed conquest turns.
 for(const c of clients)c.pause();await call(host,'stop');
 const db=new DatabaseSync(join(dir,'host.sqlite'));
 const row=db.prepare('SELECT canonical_state FROM matches WHERE id = ?').get(matchId) as {canonical_state:string};
 const envelope=JSON.parse(row.canonical_state),state=envelope.data;
 state.phase='attack';state.reinforcements=0;state.turnIndex=0;
 state.territories.alaska={owner:'seat_1',troops:8};state.territories.alberta={owner:'seat_2',troops:3};
 const attackerCard=state.tacticalDeck.find((c:any)=>c.type==='critical-hit'),defenderCard=state.tacticalDeck.find((c:any)=>c.type==='reinforce');
 state.players[0].tacticalCards=[attackerCard];state.players[1].tacticalCards=[defenderCard];
 state.tacticalDeck=state.tacticalDeck.filter((c:any)=>c.id!==attackerCard.id&&c.id!==defenderCard.id);
 assert.equal(captureGlobeGameModule.deserializeState(envelope).valid,true);
 db.prepare('UPDATE matches SET canonical_state = ? WHERE id = ?').run(JSON.stringify(envelope),matchId);db.close();status=await start();
 const reconnect=async()=>{for(const [c,name] of [[first,'First'],[second,'Second'],[viewer,'Viewer']] as const){await c.connect(status.connection!,'capture-globe.conquest.v1',undefined,name,status.serverId);await c.openMatch(matchId);}};
 await reconnect();
 assert.equal((first.getSnapshot().match!.state as any).tacticalHand[0].type,'critical-hit');
 assert.equal((second.getSnapshot().match!.state as any).tacticalHand[0].type,'reinforce');
 assert.deepEqual((viewer.getSnapshot().match!.state as any).tacticalHand,[]);
 await first.sendAction({type:'attack',from:'alaska',to:'alberta',dice:3,tacticalCardIds:[attackerCard.id]});
 await second.openMatch(matchId);await viewer.openMatch(matchId);
 const pending=second.getSnapshot().match!;assert.equal((pending.state as any).phase,'defend');
 assert.deepEqual(pending.phase.eligibleActors,['seat_2']);assert.deepEqual(viewer.getSnapshot().match!.availableActions,[]);
 const revision=pending.revision;
 await first.sendAction({type:'defend',tacticalCardIds:[]});assert.equal(first.getSnapshot().match!.revision,revision);
 for(const c of clients)c.pause();await call(host,'stop');status=await start();await reconnect();
 assert.equal((second.getSnapshot().match!.state as any).phase,'defend');assert.equal(second.getSnapshot().match!.revision,revision);
 await second.sendAction({type:'defend',tacticalCardIds:[defenderCard.id]});
 const resolved=second.getSnapshot().match!;assert.equal(resolved.revision,revision+1);assert.notEqual((resolved.state as any).phase,'defend');
 assert.equal((resolved.state as any).tacticalHand.length,0);
 const troops=(resolved.state as any).territories.alberta.troops;assert(troops>=3&&troops<=5);
 await second.sendAction({type:'defend',tacticalCardIds:[defenderCard.id]});assert.equal(second.getSnapshot().match!.revision,resolved.revision);
 await viewer.openMatch(matchId);assert.deepEqual((viewer.getSnapshot().match!.state as any).tacticalHand,[]);
});
