import React from 'react';
import Svg,{Circle,Path,Rect} from 'react-native-svg';

/** Original Civil War-era officer portrait, distinct from the cavalry troop token. */
export function CaptureCommanderIcon({size=28,color='#3f6f8f'}:{size?:number;color?:string}){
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
