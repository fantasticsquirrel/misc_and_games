import React from 'react';
import Svg,{Path,Rect} from 'react-native-svg';
/** Original masonry fort silhouette, distinct from every troop and commander. */
export function CaptureFortressIcon({size=24}:{size?:number}){return <Svg width={size} height={size} viewBox="0 0 28 28" accessible={false}><Path d="M3 24V7H7V11H11V7H17V11H21V7H25V24Z" fill="#9b9e94" stroke="#303e3b" strokeWidth="1.6"/><Path d="M8 24V17Q14 10 20 17V24Z" fill="#343e38"/><Path d="M3 14H9M19 14H25M4 19H8M20 19H24" stroke="#d9d9c8" strokeWidth="1.3"/><Rect x="1" y="24" width="26" height="2" fill="#303e3b"/></Svg>;}
