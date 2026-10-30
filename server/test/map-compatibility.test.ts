import assert from 'node:assert/strict';
import test from 'node:test';
import type { Pool } from 'pg';
import { LanMultiplayerClient, createMemoryVault, type RequestTransport } from '@little-game-hub/multiplayer-client';
import { IdentityService } from '../src/identity.js';
import { LobbyService, type RoomView } from '../src/lobby.js';
import { MatchCoordinator } from '../src/coordinator.js';
import { createProductionRegistry } from '../src/modules.js';
import { createSecretHasher } from '../src/security.js';
import { parseSupportedCaptureMaps, requireCaptureMapSupport, requirePersistedCaptureMapSupport } from '../src/map-compatibility.js';

const gameId = 'capture-globe.conquest.v1', earth = 'earth-classic-v1';
const supported = [earth];
const roomId = '22222222-2222-4222-8222-222222222222';
const playerId = '11111111-1111-4111-8111-111111111111';
const matchId = '33333333-3333-4333-8333-333333333333';
const room = { id: roomId, status: 'lobby', host_player_id: playerId, min_seats: 2, max_seats: 8,
  max_members: 16, game_id: gameId, settings: { mapId: earth }, expired: false };
function harness(answer: (sql: string, values: unknown[]) => unknown[] = () => []) {
  const queries: string[] = [];
  const pool = { connect: async () => ({ release: () => {}, query: async (raw: string, values: unknown[] = []) => {
    const sql = raw.replace(/\s+/g, ' ').trim(); queries.push(sql);
    const rows = sql.startsWith('INSERT INTO rooms') ? [{ id: values[0] }] : /^(BEGIN|COMMIT|ROLLBACK)/.test(sql) ? [] : answer(sql, values);
    return { rows, rowCount: rows.length };
  } }) } as unknown as Pool;
  const identities = { lockSession: async () => ({ playerId, sessionId: 'session', deviceId: 'device' }),
    assertSessionCurrent: async () => {} } as unknown as IdentityService;
  const hasher = createSecretHasher(Buffer.alloc(32, 7)), registry = createProductionRegistry();
  return { queries, lobby: new LobbyService(pool, identities, registry, hasher),
    coordinator: new MatchCoordinator(pool, identities, registry, hasher) };
}
const mutation = (sql: string) => /^(INSERT|UPDATE|DELETE)/.test(sql);

test('map negotiation consumes only a bounded, unique capability query and preserves reconciliation/cursors', () => {
  const url = new URL(`https://localhost/v1/matches/id?sinceRevision=2&supportedCaptureMaps=${earth},future-map`);
  assert.deepEqual(parseSupportedCaptureMaps(url), [earth, 'future-map']);
  assert.equal(url.search, '?sinceRevision=2');
  assert.deepEqual(parseSupportedCaptureMaps(new URL('https://localhost/v1/rooms')), []);
  for (const query of ['', `${earth},${earth}`, `${earth}&supportedCaptureMaps=${earth}`, 'BAD', 'a'.repeat(65),
    Array.from({ length: 17 }, (_, index) => `map-${index}`).join(',')]) {
    assert.throws(() => parseSupportedCaptureMaps(new URL(`https://localhost/?supportedCaptureMaps=${query}`)), { code: 'invalid-request' });
  }
});

test('Versioned Earth and Shattered require explicit map support; module pins and legacy maps are unchanged', () => {
  assert.throws(() => requireCaptureMapSupport(gameId, { mapId: earth }, []), { code: 'game-update-required' });
  assert.throws(() => requirePersistedCaptureMapSupport(gameId, { data: { mapId: earth } }, []), { code: 'game-update-required' });
  requireCaptureMapSupport(gameId, { mapId: earth }, supported);
  for (const mapId of ['globe', 'archipelago', 'ringlands', 'ringlands-v2', 'ringlands-v3', 'meridian-reach-v1', 'shattered-reaches-v1']) {
    requireCaptureMapSupport(gameId, { mapId }, []);
    requirePersistedCaptureMapSupport(gameId, { data: { mapId } }, []);
  }
  for (const id of ['chess.casual.v1', 'checkers.american.v1']) requireCaptureMapSupport(id, { mapId: earth }, []);
  assert.equal(createProductionRegistry().get(gameId).manifest.moduleVersion, '1.0.0');
});

test('unsupported Earth creation fails before opening a transaction or creating a room', async () => {
  const h = harness();
  await assert.rejects(h.lobby.createRoom('token', gameId, { mapId: earth }), { code: 'game-update-required' });
  assert.deepEqual(h.queries, []);
});

test('updated Earth and Shattered creation retain normal room/host membership writes', async () => {
  for (const mapId of [earth, 'shattered-reaches-v2']) {
    const h = harness(); h.lobby.getRoom = async (_token, id) => ({ id }) as RoomView;
    const created = await h.lobby.createRoom('token', gameId, { mapId }, [mapId]);
    assert.match(created.roomCode, /^[A-HJ-NP-Z2-9]{4}$/);
    assert.equal(h.queries.filter(mutation).length, 2);
    assert(h.queries.some(sql => sql.startsWith('INSERT INTO rooms')));
    assert(h.queries.some(sql => sql.startsWith('INSERT INTO room_members')));
  }
});

test('unsupported Earth rematch viewing rejects before new viewer membership', async () => {
  const h = harness(sql => sql === 'SELECT room_id FROM matches WHERE id = $1' ? [{ room_id: roomId }]
    : sql.includes('SELECT rl.rematch_match_id') ? [{ rematch_match_id: matchId }]
    : sql.includes('FROM room_members') ? [{ active: true, role: 'viewer' }]
    : sql.includes('FROM rooms r JOIN matches') ? [{ ...room, status: 'started' }] : []);
  await assert.rejects(h.lobby.watchRematch('token', matchId), { code: 'game-update-required' });
  assert.equal(h.queries.some(mutation), false);
});

for (const mode of ['player', 'viewer'] as const) {
  for (const existing of [false, true]) test(`unsupported Earth ${mode} admission/rejoin (${existing}) rejects before membership writes`, async () => {
    const h = harness(sql => sql.includes('FROM rooms') ? [room] : sql.includes('FROM room_members')
      ? [{ active: existing, role: mode === 'viewer' ? 'viewer' : 'member' }] : []);
    await assert.rejects(h.lobby.joinRoom('token', 'ABCD234567', mode), { code: 'game-update-required' });
    assert.equal(h.queries.some(mutation), false);
    assert.equal(h.queries.some(sql => sql.includes('FROM room_members')), false);
  });
  test(`supported Earth ${mode} admission reaches the membership transaction`, async () => {
    const h = harness(sql => sql.includes('FROM rooms') ? [room] : sql.startsWith('SELECT count') ? [{ count: '1', viewers: '0' }] : []);
    h.lobby.getRoom = async () => ({ id: roomId }) as RoomView;
    assert.equal((await h.lobby.joinRoom('token', 'ABCD234567', mode, supported)).id, roomId);
    assert.equal(h.queries.filter(mutation).length, 1);
  });
}

for (const operation of ['read', 'seat', 'ready', 'computer', 'start'] as const) {
  test(`downgraded Earth member cannot ${operation} a persisted room`, async () => {
    const h = harness(sql => sql.includes('FROM rooms') ? [room] : sql.includes('FROM room_members') ? [{ active: true, role: 'host' }] : []);
    const call = operation === 'read' ? h.lobby.getRoom('token', roomId)
      : operation === 'seat' ? h.lobby.claimSeat('token', roomId, 0)
      : operation === 'ready' ? h.lobby.setReady('token', roomId, true)
      : operation === 'computer' ? h.lobby.setComputerSeat('token', roomId, 1, 3)
      : h.lobby.startMatch('token', roomId);
    await assert.rejects(call, { code: 'game-update-required' });
    assert.equal(h.queries.some(mutation), false);
  });
}

for (const role of ['host', 'viewer'] as const) test(`persisted Earth ${role} projection is gated without changing receipts or state`, async () => {
  const match = { id: matchId, room_id: roomId, game_id: gameId, revision: 0, module_version: '1.0.0',
    rules_version: 'conquest-1', state_schema_version: '1', canonical_state: { data: { mapId: earth } } };
  const h = harness(sql => sql.includes('FROM matches m') ? [match] : sql.includes('FROM room_members')
    ? [{ active: true, role }] : sql.includes('FROM match_seats') ? [{ actor_id: 'seat_1', revoked_at: null }] : []);
  await assert.rejects(h.coordinator.getMatchView('token', matchId), { code: 'game-update-required' });
  if (role === 'host') {
    const command = { protocolVersion: 3 as const, matchId, commandId: 'blocked', expectedRevision: 0 };
    await assert.rejects(h.coordinator.executeAction('token', { ...command, type: 'game.action', action: { type: 'begin-deploy' } }), { code: 'game-update-required' });
    await assert.rejects(h.coordinator.executeAction('token', { ...command, type: 'match.lifecycle', action: { type: 'resign' } }), { code: 'game-update-required' });
    await assert.rejects(h.coordinator.advanceComputers('token', { ...command, type: 'match.computers.advance' }), { code: 'game-update-required' });
  }
  assert.equal(h.queries.some(sql => mutation(sql) || sql.includes('receipts')), false);
});

for (const earthServer of [false, true]) test(`client negotiates map requests only with an Earth-aware server (${earthServer})`, async t => {
  const requests: Array<Parameters<RequestTransport['request']>[0]> = [];
  const manifest = createProductionRegistry().get(gameId).manifest;
  const pin = `sha256/${'A'.repeat(43)}=`;
  const transport: RequestTransport = { cancelAll() {}, async request(request) {
    requests.push(request);
    const url = new URL(request.path, 'https://localhost');
    if (url.pathname === '/v1/server') return { status: 200, body: { protocolVersion: 3, serverId: `lgh_${'B'.repeat(43)}`,
      serverName: 'Test', certificatePin: pin, games: [{ ...manifest, clientCapabilities: [
        ...manifest.clientCapabilities.filter(capability => !['capture-earth-classic-v1','capture-shattered-reaches-v2'].includes(capability)), ...(earthServer ? ['capture-earth-classic-v1'] : []),
      ] }] } };
    if (url.pathname === '/v1/pairings/redeem') return { status: 201, body: { deviceCredential: `dev_${'D'.repeat(43)}`,
      sessionToken: `sess_${'S'.repeat(43)}`, sessionExpiresAt: '2027-01-01T00:00:00Z', playerId, displayName: 'Player' } };
    if (url.pathname === '/v1/matches') return { status: 200, body: { matches: [] } };
    if (url.pathname === '/v1/rooms' && request.method === 'GET') return { status: 200, body: { rooms: [] } };
    return { status: 409, body: { error: { code: 'test-request-reached-server' } } };
  } };
  const client = new LanMultiplayerClient(() => transport, createMemoryVault(), () => 'command', 60_000);
  t.after(() => client.changeServer());
  await client.connect({ host: '127.0.0.1', port: 8443, certificatePin: pin }, gameId, 'PAIR');
  await assert.rejects(client.createRoom({ mapId: earth }), { code: earthServer ? 'test-request-reached-server' : 'game-update-required' });
  assert.equal(requests.filter(request => request.method === 'POST' && request.path.startsWith('/v1/rooms')).length, earthServer ? 1 : 0);
  if (!earthServer) assert.match(client.getSnapshot().error ?? '', /version|update/i);
  await assert.rejects(client.createRoom({ mapId: 'globe' }), { code: 'game-update-required' });
  await assert.rejects(client.joinRoom('ABCD234567'), { code: 'test-request-reached-server' });
  await assert.rejects(client.watchRoom('ABCD234567'), { code: 'test-request-reached-server' });
  await assert.rejects(client.openRoom(roomId), { code: 'test-request-reached-server' });
  await assert.rejects(client.openMatch(matchId), { code: 'test-request-reached-server' });
  for (const request of requests) {
    const url = new URL(request.path, 'https://localhost');
    assert.equal(url.searchParams.get('supportedCaptureMaps'), earthServer && /^\/v1\/(rooms|matches)/.test(url.pathname) ? `${earth},commanders-v1,classic-setup-v1,tactical-deck-v1,capital-cities-v1,forced-march-v1` : null);
  }
  assert(requests.some(request => request.path.includes('sinceRevision=0')), 'capability keeps the existing reconciliation parameter');
});

for (const mapId of ['globe','archipelago','ringlands','ringlands-v2','ringlands-v3','meridian-reach-v1','shattered-reaches-v1']) test(`new room rejects retired ${mapId} before database writes while legacy reads remain supported`, async () => {
  const h=harness();
  await assert.rejects(h.lobby.createRoom('token',gameId,{mapId},[earth,'shattered-reaches-v2']),{code:'invalid-request'});
  assert.deepEqual(h.queries,[]);
  requirePersistedCaptureMapSupport(gameId,{data:{mapId}},[]);
});
test('Shattered v2 requires explicit client support on creates and persisted reads', async()=>{
  const mapId='shattered-reaches-v2',h=harness();
  await assert.rejects(h.lobby.createRoom('token',gameId,{mapId},[earth]),{code:'game-update-required'});
  assert.deepEqual(h.queries,[]);
  assert.throws(()=>requirePersistedCaptureMapSupport(gameId,{data:{mapId}},[earth]),{code:'game-update-required'});
  requirePersistedCaptureMapSupport(gameId,{data:{mapId}},[mapId]);
});

for(const shatteredServer of [false,true]) test(`client advertises Shattered v2 only to a capable host (${shatteredServer})`,async t=>{
  const requests:Array<Parameters<RequestTransport['request']>[0]>=[];
  const manifest=createProductionRegistry().get(gameId).manifest,pin=`sha256/${'A'.repeat(43)}=`;
  const transport:RequestTransport={cancelAll(){},async request(request){
    requests.push(request);const url=new URL(request.path,'https://localhost');
    if(url.pathname==='/v1/server')return{status:200,body:{protocolVersion:3,serverId:`lgh_${'B'.repeat(43)}`,serverName:'Test',certificatePin:pin,games:[{...manifest,clientCapabilities:manifest.clientCapabilities.filter(capability=>shatteredServer||capability!=='capture-shattered-reaches-v2')} ]}};
    if(url.pathname==='/v1/pairings/redeem')return{status:201,body:{deviceCredential:`dev_${'D'.repeat(43)}`,sessionToken:`sess_${'S'.repeat(43)}`,sessionExpiresAt:'2027-01-01T00:00:00Z',playerId,displayName:'Player'}};
    if(url.pathname==='/v1/matches')return{status:200,body:{matches:[]}};
    if(url.pathname==='/v1/rooms'&&request.method==='GET')return{status:200,body:{rooms:[]}};
    return{status:409,body:{error:{code:'test-request-reached-server'}}};
  }};
  const client=new LanMultiplayerClient(()=>transport,createMemoryVault(),()=> 'command',60000);t.after(()=>client.changeServer());
  await client.connect({host:'127.0.0.1',port:8443,certificatePin:pin},gameId,'PAIR');
  await assert.rejects(client.createRoom({mapId:'shattered-reaches-v2'}),{code:shatteredServer?'test-request-reached-server':'game-update-required'});
  assert.equal(requests.filter(request=>request.method==='POST'&&request.path.startsWith('/v1/rooms')).length,shatteredServer?1:0);
  for(const request of requests){const url=new URL(request.path,'https://localhost');if(/^\/v1\/(rooms|matches)/.test(url.pathname))assert.equal(url.searchParams.get('supportedCaptureMaps'),shatteredServer?`${earth},shattered-reaches-v2,commanders-v1,classic-setup-v1,tactical-deck-v1,capital-cities-v1,forced-march-v1`:`${earth},commanders-v1,classic-setup-v1,tactical-deck-v1,capital-cities-v1,forced-march-v1`);}
});


test('commander games require explicit rule support on room and persisted match boundaries',()=>{
 const settings={mapId:earth,customRules:{commanders:true}};
 assert.throws(()=>requireCaptureMapSupport(gameId,settings,[earth]),{code:'game-update-required'});
 assert.throws(()=>requirePersistedCaptureMapSupport(gameId,{data:settings},[earth]),{code:'game-update-required'});
 requireCaptureMapSupport(gameId,settings,[earth,'commanders-v1']);
 requireCaptureMapSupport(gameId,{mapId:earth,customRules:{commanders:false}},[earth]);
});
test('commander creation rejects old clients and malformed rules before mutation',async()=>{
 const h=harness();
 await assert.rejects(h.lobby.createRoom('token',gameId,{mapId:earth,customRules:{commanders:true}},[earth]),{code:'game-update-required'});
 for(const customRules of [null,[],{commanders:'yes'},{commanders:true,other:true},{}]){
  await assert.rejects(h.lobby.createRoom('token',gameId,{mapId:earth,customRules} as any,[earth,'commanders-v1']),{code:'invalid-request'});
 }
 assert.deepEqual(h.queries,[]);
});

test('classic setup compatibility is independently negotiated',()=>{
 const settings={mapId:earth,customRules:{commanders:false,classicSetup:true}};
 assert.throws(()=>requireCaptureMapSupport(gameId,settings,[earth,'commanders-v1']),{code:'game-update-required'});
 requireCaptureMapSupport(gameId,settings,[earth,'classic-setup-v1']);
 assert.throws(()=>requirePersistedCaptureMapSupport(gameId,{data:{...settings,customRules:{commanders:true,classicSetup:true}}},[earth,'classic-setup-v1']),{code:'game-update-required'});
 requireCaptureMapSupport(gameId,{...settings,customRules:{commanders:true,classicSetup:true}},[earth,'classic-setup-v1','commanders-v1']);
});


test('tactical deck rule is independently negotiated and malformed settings rejected',async()=>{
 const settings={mapId:earth,customRules:{commanders:false,tacticalDeck:true}};
 assert.throws(()=>requireCaptureMapSupport(gameId,settings,[earth,'commanders-v1','classic-setup-v1']),{code:'game-update-required'});
 requireCaptureMapSupport(gameId,settings,[earth,'tactical-deck-v1','forced-march-v1']);
 assert.throws(()=>requirePersistedCaptureMapSupport(gameId,{data:settings},[earth]),{code:'game-update-required'});
 const h=harness();
 await assert.rejects(h.lobby.createRoom('token',gameId,settings,[earth]),{code:'game-update-required'});
 await assert.rejects(h.lobby.createRoom('token',gameId,{...settings,customRules:{commanders:false,tacticalDeck:'yes'}} as any,[earth,'tactical-deck-v1']),{code:'invalid-request'});
 assert.deepEqual(h.queries,[]);
});


test('Capital Cities independently gates old clients and rejects malformed settings',async()=>{
 const settings={mapId:earth,customRules:{commanders:false,capitalCities:true}};
 assert.throws(()=>requireCaptureMapSupport(gameId,settings,[earth]),{code:'game-update-required'});
 requireCaptureMapSupport(gameId,settings,[earth,'capital-cities-v1']);
 const h=harness();
 await assert.rejects(h.lobby.createRoom('token',gameId,{...settings,customRules:{commanders:false,capitalCities:'yes'}} as any,[earth,'capital-cities-v1']),{code:'invalid-request'});
 assert.deepEqual(h.queries,[]);
});

test('Forced March gates new tactical games but legacy 55-card persisted matches retain compatibility',()=>{
 const settings={mapId:earth,customRules:{commanders:false,tacticalDeck:true}};
 assert.throws(()=>requireCaptureMapSupport(gameId,settings,[earth,'tactical-deck-v1']),{code:'game-update-required'});
 requireCaptureMapSupport(gameId,settings,[earth,'tactical-deck-v1','forced-march-v1']);
 requirePersistedCaptureMapSupport(gameId,{data:{...settings,territories:{}}},[earth,'tactical-deck-v1']);
 assert.throws(()=>requirePersistedCaptureMapSupport(gameId,{data:{...settings,territories:{},tacticalDeckVersion:2}},[earth,'tactical-deck-v1']),{code:'game-update-required'});
 requirePersistedCaptureMapSupport(gameId,{data:{...settings,territories:{},tacticalDeckVersion:2}},[earth,'tactical-deck-v1','forced-march-v1']);
});

for(const [rule,capability] of [['capitalCities','capture-capital-cities-v1'],['tacticalDeck','capture-forced-march-v1']] as const)test(`new client refuses ${rule} against old host before create request`,async t=>{
 const requests:Array<Parameters<RequestTransport['request']>[0]>=[];
 const manifest=createProductionRegistry().get(gameId).manifest,pin=`sha256/${'A'.repeat(43)}=`;
 const transport:RequestTransport={cancelAll(){},async request(request){
  requests.push(request);const url=new URL(request.path,'https://localhost');
  if(url.pathname==='/v1/server')return{status:200,body:{protocolVersion:3,serverId:`lgh_${'B'.repeat(43)}`,serverName:'Old host',certificatePin:pin,games:[{...manifest,clientCapabilities:manifest.clientCapabilities.filter(c=>c!==capability)}]}};
  if(url.pathname==='/v1/pairings/redeem')return{status:201,body:{deviceCredential:`dev_${'D'.repeat(43)}`,sessionToken:`sess_${'S'.repeat(43)}`,sessionExpiresAt:'2027-01-01T00:00:00Z',playerId,displayName:'Player'}};
  if(url.pathname==='/v1/matches')return{status:200,body:{matches:[]}};
  if(url.pathname==='/v1/rooms'&&request.method==='GET')return{status:200,body:{rooms:[]}};
  return{status:409,body:{error:{code:'test-request-reached-server'}}};
 }};
 const client=new LanMultiplayerClient(()=>transport,createMemoryVault(),()=> 'command',60000);t.after(()=>client.changeServer());
 await client.connect({host:'127.0.0.1',port:8443,certificatePin:pin},gameId,'PAIR');
 await assert.rejects(client.createRoom({mapId:earth,customRules:{commanders:false,[rule]:true}}),{code:'game-update-required'});
 assert.equal(requests.filter(r=>r.method==='POST'&&r.path.startsWith('/v1/rooms')).length,0);
 assert.match(client.getSnapshot().error??'',/version|update/i);
});
