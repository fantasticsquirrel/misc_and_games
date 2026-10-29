import NativeHost, {type HostOperation} from '../../modules/expo-lan-host/src';
import {parseServerQr} from '../multiplayer/pairingQr';
import type {ServerConnection} from '@little-game-hub/multiplayer-client';

export interface PairingRequestSnapshot {
  readonly requestId:string; readonly displayName:string; readonly deviceLabel:string;
  readonly comparisonCode:string; readonly expiresAt:string;
}
export interface HostStatus {
  readonly state:'unavailable'|'stopped'|'starting'|'hosting'|'stopping'|'error';
  readonly available:boolean; readonly message?:string;
  readonly connection?:ServerConnection; readonly serverId?:string; readonly serverName?:string;
}
export interface HostApi {
  getStatus():Promise<HostStatus>;
  start(options:{serverName:string}):Promise<HostStatus>;
  stop():Promise<HostStatus>;
  listPairingRequests():Promise<readonly PairingRequestSnapshot[]>;
  approvePairing(snapshot:PairingRequestSnapshot):Promise<void>;
  rejectPairing(snapshot:PairingRequestSnapshot):Promise<void>;
  issueLocalPairing(options:{displayName:string}):Promise<{pairingCode:string;expiresAt:string}>;
}
const unavailable:HostStatus={state:'unavailable',available:false,message:'Android hosting is not available in this build. You can still join an Ubuntu host.'};
const invalid=()=>new Error('The host service returned an invalid response.');
function object(value:unknown):Record<string,unknown>{if(!value||typeof value!=='object'||Array.isArray(value))throw invalid();return value as Record<string,unknown>;}
function name(value:unknown,max:number):value is string{return typeof value==='string'&&value.length>0&&value.length<=max&&!/[\p{C}]/u.test(value)&&value.normalize('NFKC').trim().replace(/\s+/gu,' ')===value;}
function iso(value:unknown):value is string{return typeof value==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString()===value;}
export function publicHostQr(status:HostStatus):string {
  if(status.state!=='hosting'||!status.available||!status.connection||!status.serverId)throw invalid();
  const {host,port,certificatePin}=status.connection;
  const payload=`LGHSERVER1:${JSON.stringify({host,port,certificatePin,serverId:status.serverId})}`;
  parseServerQr(payload);return payload;
}
export function parseHostStatus(value:unknown):HostStatus{
  const data=object(value),state=data.state;
  if(!['unavailable','stopped','starting','hosting','stopping','error'].includes(state as string)||typeof data.available!=='boolean')throw invalid();
  if((state==='unavailable')===data.available)throw invalid();
  const result:HostStatus={state:state as HostStatus['state'],available:data.available,
    ...(typeof data.message==='string'&&data.message.length<=240?{message:data.message}:{}),
    ...(name(data.serverName,64)?{serverName:data.serverName}:{})};
  if(state!=='hosting')return result;
  if(!name(data.serverName,64)||typeof data.serverId!=='string')throw invalid();
  const connection=object(data.connection);
  const ready={...result,serverId:data.serverId,connection:{host:connection.host as string,port:connection.port as number,certificatePin:connection.certificatePin as string}};
  publicHostQr(ready);return ready;
}
export function parsePairingSnapshot(value:unknown):PairingRequestSnapshot{
  const data=object(value);
  if(Object.keys(data).sort().join(',')!=='comparisonCode,deviceLabel,displayName,expiresAt,requestId'
    ||typeof data.requestId!=='string'||! /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(data.requestId)
    ||!name(data.displayName,40)||!name(data.deviceLabel,64)||typeof data.comparisonCode!=='string'||!/^\d{6}$/.test(data.comparisonCode)||!iso(data.expiresAt))throw invalid();
  return {requestId:data.requestId,displayName:data.displayName,deviceLabel:data.deviceLabel,comparisonCode:data.comparisonCode,expiresAt:data.expiresAt};
}
let serial=0;
async function request(operation:HostOperation,payload:unknown={}):Promise<unknown>{
  if(!NativeHost||!NativeHost.capability().available)throw new Error(unavailable.message);
  const id=`host-ui-${Date.now()}-${++serial}`;
  const raw=await NativeHost.request(id,operation,JSON.stringify(payload));
  if(typeof raw!=='string'||raw.length>64*1024)throw invalid();
  const envelope=object(JSON.parse(raw) as unknown);
  if(envelope.id!==id||typeof envelope.ok!=='boolean')throw invalid();
  if(!envelope.ok)throw new Error('The host service could not complete this action.');
  return envelope.result;
}
export const hostApi:HostApi={
  async getStatus(){if(!NativeHost||!NativeHost.capability().available)return unavailable;return parseHostStatus(await request('status'));},
  async start(options){if(!name(options.serverName,64))throw new Error('Enter a host name of 1–64 characters.');return parseHostStatus(await request('start',options));},
  async stop(){return parseHostStatus(await request('stop'));},
  async listPairingRequests(){const data=object(await request('pairing-list'));if(data.schemaVersion!==1||!iso(data.observedAt)||!Array.isArray(data.requests)||data.requests.length>64)throw invalid();return data.requests.map(parsePairingSnapshot);},
  async approvePairing(snapshot){const result=object(await request('approve',parsePairingSnapshot(snapshot)));if(result.requestId!==snapshot.requestId||result.status!=='approved')throw invalid();},
  async rejectPairing(snapshot){const result=object(await request('reject',parsePairingSnapshot(snapshot)));if(result.requestId!==snapshot.requestId||result.status!=='denied')throw invalid();},
  async issueLocalPairing(options){if(!name(options.displayName,40))throw new Error('Enter your name (1–40 characters).');const data=object(await request('local-pair',options));
    if(typeof data.pairingCode!=='string'||!/^pair_[A-Za-z0-9_-]{43}$/.test(data.pairingCode)||!iso(data.expiresAt)||Date.parse(data.expiresAt)<=Date.now()||Date.parse(data.expiresAt)>Date.now()+15*60_000)throw invalid();
    return {pairingCode:data.pairingCode,expiresAt:data.expiresAt};},
};
