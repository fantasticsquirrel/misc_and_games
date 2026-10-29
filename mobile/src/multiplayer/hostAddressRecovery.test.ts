import {LanMultiplayerClient,SUPPORTED_GAMES,createMemoryVault,type CredentialVault,type StoredCredentials,type RequestTransport,type TransportResponse} from '@little-game-hub/multiplayer-client';
const PIN=`sha256/${'A'.repeat(43)}=`,OTHER_PIN=`sha256/${'B'.repeat(43)}=`,SERVER=`lgh_${'A'.repeat(43)}`;
const PLAYER='11111111-1111-4111-8111-111111111111';
const connection={host:'192.168.1.10',port:8443,certificatePin:PIN};
const credentials:StoredCredentials={deviceCredential:`dev_${'D'.repeat(43)}`,sessionToken:`sess_${'S'.repeat(43)}`,sessionExpiresAt:'2099-01-01T00:00:00.000Z',playerId:PLAYER,displayName:'Host'};
const stable=`server-v2|${SERVER}|${PIN}`,legacy=`${connection.host}:${connection.port}|${SERVER}|${PIN}`;
const clients:LanMultiplayerClient[]=[];
function harness(vault:CredentialVault=createMemoryVault()){
 const requests:Array<{host:string;input:Parameters<RequestTransport['request']>[0]}>=[];
 let beforeResume:(()=>Promise<void>)|undefined;
 const client=new LanMultiplayerClient(selected=>({cancelAll(){},async request(input):Promise<TransportResponse>{
  requests.push({host:selected.host,input});
  if(input.path==='/v1/server')return {status:200,body:{protocolVersion:3,serverId:SERVER,serverName:'Family',certificatePin:selected.certificatePin,games:Object.entries(SUPPORTED_GAMES).map(([gameId,game])=>({...game,gameId,spectatorPolicy:'allowed',clientCapabilities:[...game.capabilities]}))}};
  if(input.path==='/v1/sessions/resume'){await beforeResume?.();return {status:200,body:credentials};}
  if(input.path==='/v1/pairings/redeem')return {status:200,body:credentials};
  if(input.path==='/v1/matches')return {status:200,body:{matches:[],nextCursor:null}};
  if(input.path==='/v1/rooms')return {status:200,body:{rooms:[],nextCursor:null}};
  throw new Error(`Unexpected ${input.path}`);
 }}),vault,()=> 'command',1000);
 clients.push(client);return {client,vault,requests,setBeforeResume(value:()=>Promise<void>){beforeResume=value;}};
}
afterEach(()=>{clients.splice(0).forEach(client=>client.changeServer());});
test('same verified identity at another private address resumes the same player without pairing',async()=>{
 const h=harness();await h.client.connect(connection,'chess.casual.v1','pair_test');h.client.changeServer();
 await h.client.connect({...connection,host:'192.168.1.42'},'chess.casual.v1');
 expect(h.client.getSnapshot().identity?.playerId).toBe(PLAYER);
 expect(h.requests.filter(item=>item.input.path==='/v1/pairings/redeem')).toHaveLength(1);
 const resumed=h.requests.find(item=>item.input.path==='/v1/sessions/resume');
 expect(resumed?.host).toBe('192.168.1.42');expect(resumed?.input.body).toEqual({deviceCredential:credentials.deviceCredential});
});
test('different certificate pin never loads or sends another host credential',async()=>{
 const h=harness();await h.client.connect(connection,'chess.casual.v1','pair_test');h.client.changeServer();
 h.requests.length=0;await h.client.connect({...connection,host:'192.168.1.42',certificatePin:OTHER_PIN},'chess.casual.v1');
 expect(h.client.getSnapshot().stage).toBe('pairing-required');expect(h.requests).toHaveLength(1);expect(h.requests[0]?.input.path).toBe('/v1/server');
});
test('legacy Ubuntu endpoint credential migrates only after authenticated stable save',async()=>{
 const vault=createMemoryVault();await vault.save(legacy,credentials);const h=harness(vault);
 await h.client.connect(connection,'chess.casual.v1');
 expect(await vault.load(stable)).toEqual(credentials);expect(await vault.load(legacy)).toBeNull();expect(h.client.getSnapshot().identity?.playerId).toBe(PLAYER);
 h.client.changeServer();await h.client.connect({...connection,host:'192.168.1.42'},'chess.casual.v1');expect(h.client.getSnapshot().stage).toBe('home');
});
test('failed stable save retains the only legacy copy',async()=>{
 const memory=createMemoryVault();await memory.save(legacy,credentials);
 const vault={...memory,save:jest.fn(async()=>{throw new Error('disk unavailable');})};const h=harness(vault);
 await expect(h.client.connect(connection,'chess.casual.v1')).rejects.toThrow('disk unavailable');
 expect(await memory.load(legacy)).toEqual(credentials);expect(await memory.load(stable)).toBeNull();
});
test('legacy compare-removal preserves a newer concurrently saved credential',async()=>{
 const memory=createMemoryVault();await memory.save(legacy,credentials);
 const newer={...credentials,deviceCredential:`dev_${'N'.repeat(43)}`};
 const vault={...memory,async save(key:string,value:StoredCredentials){await memory.save(key,value);if(key===stable)await memory.save(legacy,newer);}};
 const h=harness(vault);await h.client.connect(connection,'chess.casual.v1');
 expect(await memory.load(legacy)).toEqual(newer);expect(await memory.load(stable)).toEqual(credentials);
});
test('changing server during legacy resume cannot migrate or delete credentials later',async()=>{
 const memory=createMemoryVault();await memory.save(legacy,credentials);const h=harness(memory);
 let resolve!:()=>void;let entered!:()=>void;const waiting=new Promise<void>(done=>{entered=done;});
 h.setBeforeResume(()=>{entered();return new Promise<void>(done=>{resolve=done;});});
 const connecting=h.client.connect(connection,'chess.casual.v1');await waiting;h.client.changeServer();resolve();await connecting;
 expect(await memory.load(legacy)).toEqual(credentials);expect(await memory.load(stable)).toBeNull();expect(h.client.getSnapshot().identity).toBeNull();
});
test('a cancelled approval with unconfirmed storage cleanup cannot be revived by changing address',async()=>{
 jest.useFakeTimers();
 const memory=createMemoryVault();let finishSave!:()=>void;
 const vault:CredentialVault={...memory,async save(key,value){await memory.save(key,value);await new Promise<void>(resolve=>{finishSave=resolve;});},async removeIfMatches(){throw new Error('storage unavailable');}};
 const view={requestId:'22222222-2222-4222-8222-222222222222',comparisonCode:'123456',displayName:'Host',deviceLabel:'Phone',expiresAt:new Date(Date.now()+300_000).toISOString(),status:'pending'};
 const resume=jest.fn();const client=new LanMultiplayerClient(()=>({cancelAll(){},async request(input):Promise<TransportResponse>{
  if(input.path==='/v1/server')return {status:200,body:{protocolVersion:3,serverId:SERVER,serverName:'Family',certificatePin:PIN,pairingApproval:true,games:Object.entries(SUPPORTED_GAMES).map(([gameId,game])=>({...game,gameId,spectatorPolicy:'allowed',clientCapabilities:[...game.capabilities]}))}};
  if(input.path==='/v1/pairing-requests')return {status:201,body:{...view,requestProof:`req_${'Q'.repeat(43)}`}};
  if(input.path==='/v1/pairing-requests/status')return {status:200,body:view};
  if(input.path==='/v1/pairing-requests/complete')return {status:200,body:credentials};
  if(input.path==='/v1/pairing-requests/cancel')throw new Error('offline');
  if(input.path==='/v1/sessions/resume'){resume();return {status:200,body:credentials};}
  throw new Error('Unexpected request');
 }}),vault,()=> 'cmd',1000);clients.push(client);
 try {
  await client.connect(connection,'chess.casual.v1');await client.requestPairingApproval('Host','Phone');view.status='approved';
  await jest.advanceTimersByTimeAsync(2000);client.cancelPairingRequest();finishSave();await jest.advanceTimersByTimeAsync(0);
  await expect(client.connect({...connection,host:'192.168.1.42'},'chess.casual.v1')).rejects.toThrow('pairing-cleanup-unconfirmed');
  expect(resume).not.toHaveBeenCalled();expect(client.getSnapshot().identity).toBeNull();
 } finally {client.changeServer();jest.useRealTimers();}
});
