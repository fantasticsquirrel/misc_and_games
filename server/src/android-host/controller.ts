import { mkdir, chmod, lstat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { isAbsolute, join } from 'node:path';
import { IdentityService } from '../identity.js';
import { LobbyService } from '../lobby.js';
import { MatchCoordinator } from '../coordinator.js';
import { createProductionRegistry } from '../modules.js';
import { createSecretHasher } from '../security.js';
import { checkDatabaseReadiness } from '../database.js';
import { ProductionNetworkPolicy, type ProductionNetworkSelection } from '../network-policy.js';
import { ProductionLanTlsTransport } from '../transport.js';
import { SqlitePool } from '../sqlite/pool.js';
import { prepareHostIdentity, publicHostIdentity, type HostIdentity } from './identity.js';
import type { ControlRequest } from './control.js';

export interface HostStatus {
  readonly state:'stopped'|'starting'|'hosting'|'stopping'|'error';
  readonly available:true;
  readonly message?:string;
  readonly connection?:{host:string;port:number;certificatePin:string};
  readonly serverId?:string;
  readonly serverName?:string;
}
type HostTransport=Pick<ProductionLanTlsTransport,'listen'|'close'>;
export interface HostPlatform {
  selectNetwork(selection:ProductionNetworkSelection):ProductionNetworkPolicy;
  createTransport(options:ConstructorParameters<typeof ProductionLanTlsTransport>[0]):HostTransport;
}
const nativePlatform:HostPlatform={selectNetwork:selection=>ProductionNetworkPolicy.create(selection),createTransport:options=>new ProductionLanTlsTransport(options)};
interface HostResources {pool:SqlitePool;identities:IdentityService;transport?:HostTransport}
const object=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==='object'&&!Array.isArray(value);
const PORT=8443;

/** The only operator API. Invoked by private native IPC, never registered as a LAN HTTP route. */
export class AndroidHostController {
  #status:HostStatus={state:'stopped',available:true};
  #resources:HostResources|undefined;
  #queue:Promise<unknown>=Promise.resolve();
  #closed=false;
  constructor(readonly dataDir:string,readonly persistIdentity:(identity:HostIdentity)=>Promise<void>,readonly platform:HostPlatform=nativePlatform) {
    if(!isAbsolute(dataDir))throw new Error('Host data directory must be absolute');
  }
  request(request:ControlRequest):Promise<unknown> {
    const task=this.#queue.then(()=>this.#dispatch(request));this.#queue=task.catch(()=>{});return task;
  }
  async #dispatch(request:ControlRequest):Promise<unknown> {
    if(this.#closed)throw new Error('Host controller closed');
    const payload=request.payload;
    switch(request.op) {
      case 'getStatus':return this.#status;
      case 'start':return this.#start(payload);
      case 'stop':await this.#stop();return this.#status;
      case 'listPairingRequests':return this.#requireHosting().identities.pairingRequests.list();
      case 'approvePairing':return this.#requireHosting().identities.pairingRequests.decide(payload,'approve');
      case 'rejectPairing':return this.#requireHosting().identities.pairingRequests.decide(payload,'deny');
      case 'issueLocalPairing':
        if(typeof payload.displayName!=='string')throw new Error('Display name required');
        return this.#requireHosting().identities.issuePairingCode(payload.displayName);
      default:throw new Error('Unknown private host operation');
    }
  }
  #requireHosting():HostResources {
    if(this.#status.state!=='hosting'||!this.#resources)throw new Error('Host is not running');return this.#resources;
  }
  async #start(payload:Record<string,unknown>):Promise<HostStatus> {
    if(this.#status.state==='hosting')return this.#status;
    if(this.#resources)throw new Error('Previous host cleanup has not completed');
    if(!object(payload.network)||typeof payload.serverName!=='string')throw new Error('Native Wi-Fi selection required');
    const network=payload.network;
    if(Object.keys(network).sort().join(',')!=='allowedSubnet,bindAddress,interfaceName'
      ||typeof network.interfaceName!=='string'||typeof network.bindAddress!=='string'||typeof network.allowedSubnet!=='string')throw new Error('Invalid Wi-Fi selection');
    const name=payload.serverName.normalize('NFKC').trim();
    if(!name||name.length>64||/[\u0000-\u001f\u007f]/.test(name))throw new Error('Invalid host name');
    // Revalidate native selection against the running process's actual interface map.
    const policy=this.platform.selectNetwork(network as unknown as ProductionNetworkSelection);
    this.#status={state:'starting',available:true};
    try {
      await mkdir(this.dataDir,{recursive:true,mode:0o700});
      const dir=await lstat(this.dataDir);if(!dir.isDirectory()||dir.isSymbolicLink())throw new Error('Unsafe host data directory');
      await chmod(this.dataDir,0o700);
      const databasePath=join(this.dataDir,'host.sqlite');
      const databaseExists=await lstat(databasePath).then(stat=>{if(!stat.isFile()||stat.isSymbolicLink())throw new Error('Unsafe host database');return true;},error=>{if(error.code==='ENOENT')return false;throw error;});
      if(databaseExists&&(payload.identity===null||payload.identity===undefined))throw new Error('Encrypted host identity is missing; explicit recovery required');
      const identity=await prepareHostIdentity(policy.bindAddress,payload.identity);
      // Even existing identities receive a persistence handshake. No listener opens before a durable native acknowledgment.
      await this.persistIdentity(identity);
      const pool=new SqlitePool(databasePath);
      const material=Buffer.from(identity.credentialHashKeyBase64,'base64');
      const hasher=createSecretHasher(material);material.fill(0);
      const identities=new IdentityService(pool,hasher);
      this.#resources={pool,identities};
      await chmod(databasePath,0o600);
      const binding=createHash('sha256').update(publicHostIdentity(identity).certificatePin).update('\0').update(Buffer.from(identity.credentialHashKeyBase64,'base64')).digest('hex');
      await pool.bindIdentity(binding);
      if(!await checkDatabaseReadiness(pool))throw new Error('Android store is not ready');
      const registry=createProductionRegistry();
      const transport=this.platform.createTransport({
        tls:{key:identity.tlsKeyPem,cert:identity.tlsCertPem},
        allowedOrigin:`https://${policy.bindAddress}:${PORT}`,networkPolicy:policy,port:PORT,serverName:name,
        identities,lobby:new LobbyService(pool,identities,registry,hasher),
        coordinator:new MatchCoordinator(pool,identities,registry,hasher),readiness:()=>checkDatabaseReadiness(pool),
      });
      this.#resources.transport=transport;
      const listener=await transport.listen(),publicIdentity=publicHostIdentity(identity);
      this.#status={state:'hosting',available:true,connection:{host:listener.host,port:listener.port,certificatePin:publicIdentity.certificatePin},serverId:publicIdentity.serverId,serverName:name};
      return this.#status;
    } catch(error) {
      await this.#cleanup();this.#status={state:'error',available:true,message:'Hosting could not start safely. Check Wi-Fi and local storage.'};throw error;
    }
  }
  async #cleanup():Promise<void> {
    const resources=this.#resources;if(!resources)return;
    // Never close storage underneath accepted transport work. On failure retain resources for retry/whole-process shutdown.
    if(resources.transport)await resources.transport.close();
    await resources.pool.end();this.#resources=undefined;
  }
  async #stop():Promise<void> {
    this.#status={state:'stopping',available:true};
    try {await this.#cleanup();this.#status={state:'stopped',available:true};}
    catch(error){this.#status={state:'error',available:true,message:'Host shutdown did not complete; restart the host process.'};throw error;}
  }
  close():Promise<void> {
    this.#closed=true;const closing=this.#queue.then(()=>this.#stop());this.#queue=closing.catch(()=>{});return closing;
  }
}
