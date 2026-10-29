import { EventEmitter } from 'node:events';
import type { Duplex } from 'node:stream';
import { randomUUID } from 'node:crypto';
import type { HostIdentity } from './identity.js';

export const MAX_CONTROL_BYTES = 64 * 1024;
export interface ControlRequest { id:string; op:string; payload:Record<string,unknown> }
export type ControlHandler = (request:ControlRequest)=>Promise<unknown>;
const record = (v:unknown): v is Record<string,unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const utf8 = new TextDecoder('utf-8', { fatal:true });
function request(value:unknown): ControlRequest {
  if (!record(value) || Object.keys(value).sort().join(',') !== 'id,op,payload'
    || typeof value.id !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(value.id)
    || typeof value.op !== 'string' || value.op.length > 40 || !record(value.payload)) throw new Error('Invalid private control request');
  return value as unknown as ControlRequest;
}

/** Only a socketpair descriptor created in the private Android process may reach this channel. Never TCP/listening. */
export class PrivateHostControl extends EventEmitter {
  #buffer = Buffer.alloc(0);
  #queue = Promise.resolve();
  #pending = 0;
  #closed = false;
  readonly #ids = new Set<string>();
  readonly #identityAcks = new Map<string,{resolve:()=>void;reject:(e:Error)=>void;timer:NodeJS.Timeout}>();
  constructor(readonly stream:Duplex, readonly handler:ControlHandler) {
    super();
    stream.on('data',(data:Buffer)=>{try {this.#receive(data);} catch {this.close(new Error('Private control protocol failed'));}});
    stream.once('error',()=>this.close(new Error('Private control disconnected')));
    stream.once('close',()=>this.close(new Error('Private control disconnected')));
    stream.once('end',()=>this.close(new Error('Private control disconnected')));
  }
  #send(value:unknown): void {
    if(this.#closed) throw new Error('Private control disconnected');
    const body = Buffer.from(JSON.stringify(value));
    if(body.length > MAX_CONTROL_BYTES || this.stream.writableLength > MAX_CONTROL_BYTES * 8) throw new Error('Private control backpressure');
    const header = Buffer.alloc(4); header.writeUInt32BE(body.length);
    this.stream.write(Buffer.concat([header,body]));
  }
  #receive(chunk:Buffer): void {
    if(this.#closed) return;
    // Data chunks can contain multiple frames; process incrementally without unbounded aggregation.
    let offset=0;
    while(offset<chunk.length) {
      const needed=this.#buffer.length<4 ? 4-this.#buffer.length : 4+this.#buffer.readUInt32BE(0)-this.#buffer.length;
      const count=Math.min(needed,chunk.length-offset);
      this.#buffer=Buffer.concat([this.#buffer,chunk.subarray(offset,offset+count)]); offset+=count;
      if(this.#buffer.length<4) continue;
      const length=this.#buffer.readUInt32BE(0);
      if(length<2||length>MAX_CONTROL_BYTES) throw new Error('Private control frame size');
      if(this.#buffer.length<length+4) continue;
      const parsed=request(JSON.parse(utf8.decode(this.#buffer.subarray(4)))); this.#buffer=Buffer.alloc(0);
      if(parsed.op==='identitySaved') {
        const ack=this.#identityAcks.get(parsed.id);
        if(!ack) throw new Error('Unexpected persistence acknowledgment');
        clearTimeout(ack.timer);this.#identityAcks.delete(parsed.id);
        if(parsed.payload.ok===true) ack.resolve(); else ack.reject(new Error('Host identity could not be saved'));
        continue;
      }
      if(this.#pending>=32||this.#ids.has(parsed.id)) throw new Error('Private control request limit');
      this.#pending++;this.#ids.add(parsed.id);
      this.#queue=this.#queue.then(async()=>{
        if(this.#closed)return;
        try {this.#send({id:parsed.id,ok:true,result:await this.handler(parsed)});}
        catch {if(!this.#closed)this.#send({id:parsed.id,ok:false,error:{code:'host-operation-failed',message:'The host operation could not complete safely.'}});}
      }).catch(()=>this.close(new Error('Private control failed'))).finally(()=>{this.#pending--;this.#ids.delete(parsed.id);});
    }
  }
  saveIdentity(identity:HostIdentity):Promise<void> {
    if(this.#identityAcks.size) return Promise.reject(new Error('Identity persistence already pending'));
    return new Promise((resolve,reject)=>{
      const id=randomUUID();
      const timer=setTimeout(()=>{this.#identityAcks.delete(id);reject(new Error('Identity persistence timed out'));},15_000);
      this.#identityAcks.set(id,{resolve,reject,timer});
      try {this.#send({event:'saveIdentity',id,identity});} catch(error) {clearTimeout(timer);this.#identityAcks.delete(id);reject(error);}
    });
  }
  close(reason=new Error('Private control closed')):void {
    if(this.#closed)return;this.#closed=true;
    for(const ack of this.#identityAcks.values()){clearTimeout(ack.timer);ack.reject(reason);}this.#identityAcks.clear();
    this.#buffer.fill(0);this.#buffer=Buffer.alloc(0);this.stream.destroy();this.emit('closed');
  }
}
