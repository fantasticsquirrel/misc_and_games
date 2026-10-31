import React from 'react';
import Svg,{Circle,Path,Rect} from 'react-native-svg';

/** Original Civil War-era officer portrait, distinct from the cavalry troop token. */
export function CaptureCommanderIcon({size=28,color='#3f6f8f',compact=false}:{size?:number;color?:string;compact?:boolean}){
 if(compact)return <Svg width={size} height={size} viewBox="0 0 32 32" accessible={false}>
   <Circle cx="16" cy="16" r="15" fill="#20312d" stroke="#ffe39a" strokeWidth="1.8"/>
   <Path d="M6 28Q7 20 13 20H19Q25 20 26 28Z" fill={color} stroke="#ffe39a" strokeWidth="1.4"/>
   <Path d="M11 11H21V15Q21 21 16 21Q11 21 11 15Z" fill="#efc99b"/>
   <Path d="M9 11L10 6Q16 3 22 6L23 11Z" fill={color} stroke="#ffe39a" strokeWidth="1.4"/>
   <Path d="M9 12H24" stroke="#ffe39a" strokeWidth="2"/>
 </Svg>;
 return <Svg width={size} height={size} viewBox="0 0 32 32" accessible={false}>
   <Circle cx="16" cy="16" r="15" fill="#20312d" stroke="#ffe39a" strokeWidth="1.8"/>
   <Path d="M7 29L8 22Q10 19 13 19H19Q23 20 24 23L25 29Z" fill={color} stroke="#f7df9a" strokeWidth=".8"/>
   <Path d="M12 16L13 21L16 24L19 21L20 16Z" fill="#e0b989"/>
   <Path d="M11 10Q10 15 13 18Q16 21 19 18Q22 15 21 10Z" fill="#efc99b" stroke="#172b26" strokeWidth=".8"/>
   <Path d="M9 10L10 5Q16 2 22 6L23 10Z" fill={color} stroke="#f7df9a" strokeWidth=".8"/>
   <Path d="M9 10H24L22 13H11Z" fill="#152c34"/>
   <Path d="M16 4.8L16.7 6.8L19 6.8L17.2 8.1L17.8 10L16 8.8L14.2 10L14.8 8.1L13 6.8L15.3 6.8Z" fill="#ffe39a"/>
   <Path d="M11 21L14 23M21 21L18 23" stroke="#ffe39a" strokeWidth="2"/>
   <Rect x="15.5" y="24" width="1.2" height="1.2" fill="#ffe39a"/><Rect x="15.5" y="27" width="1.2" height="1.2" fill="#ffe39a"/>
 </Svg>;
}
