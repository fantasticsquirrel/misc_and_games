import {readFileSync} from 'node:fs';
import {TextDecoder as NodeTextDecoder} from 'node:util';
import {prepareZXingModule,readBarcodes} from 'zxing-wasm/reader';
import {hostQrMatrix} from './HostQr';
import {parseServerQr} from '../multiplayer/pairingQr';

const payload=`LGHSERVER1:${JSON.stringify({host:'192.168.1.20',port:8443,certificatePin:`sha256/${'A'.repeat(43)}=`,serverId:`lgh_${'A'.repeat(43)}`})}`;
test('the actual encoder round-trips the public host QR through an independent decoder',async()=>{
 // Decoder is test-only Node/WASM, not bundled into the Android app. Expo's
 // UTF-8-only TextDecoder mock cannot decode ZXing's UTF-16 metadata.
 const original=globalThis.TextDecoder;
 Object.defineProperty(globalThis,'TextDecoder',{value:NodeTextDecoder,configurable:true,writable:true});
 try {
 await prepareZXingModule({overrides:{wasmBinary:readFileSync(require.resolve('zxing-wasm/reader/zxing_reader.wasm'))},fireImmediately:true});
 const {modules,size}=hostQrMatrix(payload),scale=5,width=(size+8)*scale,data=new Uint8ClampedArray(width*width*4).fill(255);
 for(let y=0;y<size;y++)for(let x=0;x<size;x++)if(modules[y*size+x])for(let dy=0;dy<scale;dy++)for(let dx=0;dx<scale;dx++){
  const offset=(((y+4)*scale+dy)*width+(x+4)*scale+dx)*4;data[offset]=0;data[offset+1]=0;data[offset+2]=0;
 }
 const decoded=await readBarcodes({data,width,height:width,colorSpace:'srgb'},{formats:['QRCode']});
 expect(decoded).toHaveLength(1);expect(decoded[0]!.text).toBe(payload);expect(parseServerQr(decoded[0]!.text).connection.host).toBe('192.168.1.20');
 } finally {Object.defineProperty(globalThis,'TextDecoder',{value:original,configurable:true,writable:true});}
});
test('encoder refuses URLs, credentials and malformed host identities',()=>{
 for(const value of ['https://example.com','LGHPAIR1:secret',payload.replace('192.168.1.20','8.8.8.8')])expect(()=>hostQrMatrix(value)).toThrow();
});
