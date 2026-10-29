import test from 'node:test';
import assert from 'node:assert/strict';
import { Duplex } from 'node:stream';
import { PrivateHostControl,MAX_CONTROL_BYTES } from '../src/android-host/control.js';
function frame(value:unknown){const body=Buffer.from(JSON.stringify(value)),header=Buffer.alloc(4);header.writeUInt32BE(body.length);return Buffer.concat([header,body]);}
class Wire extends Duplex {written:Buffer[]=[]; override _read(){} override _write(chunk:Buffer,_encoding:BufferEncoding,done:()=>void){this.written.push(Buffer.from(chunk));done();}}
const turn=()=>new Promise(resolve=>setImmediate(resolve));
test('private control parses fragmented frames and serializes operations',async()=>{
 const wire=new Wire(),seen:string[]=[];const control=new PrivateHostControl(wire,async r=>{seen.push(r.op);await turn();return r.op;});
 const bytes=Buffer.concat([frame({id:'a',op:'start',payload:{}}),frame({id:'b',op:'stop',payload:{}})]);
 for(let i=0;i<bytes.length;i+=3)wire.push(bytes.subarray(i,i+3));
 await turn();await turn();await turn();
 assert.deepEqual(seen,['start','stop']);assert.equal(wire.written.length,2);control.close();
});
test('oversized and duplicate pending frames fail closed',async()=>{
 const wire=new Wire();let closed=false;const control=new PrivateHostControl(wire,async()=>new Promise(()=>{}));control.on('closed',()=>{closed=true;});
 wire.push(frame({id:'a',op:'start',payload:{}}));wire.push(frame({id:'a',op:'start',payload:{}}));await turn();assert.ok(closed);
 const second=new Wire(),c=new PrivateHostControl(second,async()=>null);const h=Buffer.alloc(4);h.writeUInt32BE(MAX_CONTROL_BYTES+1);second.push(h);await turn();assert.ok(second.destroyed);c.close();
});
test('identity acknowledgment bypasses operation queue and fails on missing persistence',async()=>{
 const wire=new Wire();const control=new PrivateHostControl(wire,async()=>null);
 const identity={version:1 as const,tlsKeyPem:'test',tlsCertPem:'test',credentialHashKeyBase64:'test'};
 const saved=control.saveIdentity(identity);const event=JSON.parse(wire.written[0]!.subarray(4).toString());
 wire.push(frame({id:event.id,op:'identitySaved',payload:{ok:true}}));await saved;
 const failed=control.saveIdentity(identity);control.close();await assert.rejects(failed);
});
test('malformed UTF-8 fails closed instead of accepting replacement characters',async()=>{
 const wire=new Wire();let called=false;
 const control=new PrivateHostControl(wire,async()=>{called=true;return null;});
 const bytes=frame({id:'a',op:'status',payload:{name:'x'}});
 bytes[bytes.indexOf(Buffer.from('"x"'))+1]=0xff;
 wire.push(bytes);await turn();assert.equal(called,false);assert.ok(wire.destroyed);control.close();
});
