import React,{useMemo} from 'react';
import Svg,{Path,Rect} from 'react-native-svg';
import {toQR} from 'toqr';
import {parseServerQr} from '../multiplayer/pairingQr';

/** Public identity only. Four blank modules on every edge are part of the QR. */
export function hostQrMatrix(payload:string):{size:number;modules:Uint8Array}{
  parseServerQr(payload);
  // This protocol is strictly ASCII. Avoid a TextEncoder dependency in Hermes.
  const modules=toQR(Uint8Array.from(payload,character=>character.charCodeAt(0)),0);
  const size=Math.sqrt(modules.length);
  if(!Number.isInteger(size)||size<21||size>177)throw new Error('Invalid QR matrix');
  return {size,modules};
}
export function HostQr({payload}:{payload:string}){
  const {size,path}=useMemo(()=>{const matrix=hostQrMatrix(payload);let path='';
    for(let y=0;y<matrix.size;y++)for(let x=0;x<matrix.size;x++)if(matrix.modules[y*matrix.size+x])path+=`M${x+4} ${y+4}h1v1h-1z`;
    return {size:matrix.size+8,path};},[payload]);
  return <Svg testID="android-host-qr" accessibilityRole="image" accessibilityLabel="Scan this host QR on another device" width={280} height={280} viewBox={`0 0 ${size} ${size}`} style={{maxWidth:'100%',alignSelf:'center'}}>
    <Rect width={size} height={size} fill="#fff"/><Path d={path} fill="#000"/>
  </Svg>;
}
