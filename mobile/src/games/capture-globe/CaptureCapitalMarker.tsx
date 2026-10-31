import React from 'react';
import {View,type StyleProp,type ViewStyle} from 'react-native';
import Svg,{Path,Circle} from 'react-native-svg';

/** Two crossed standards distinguish occupation by shape as well as color. Text belongs in selected details. */
export const CaptureCapitalMarker=React.memo(function CaptureCapitalMarker({territoryId,originalColor,currentColor,occupied,style}:{territoryId:string;originalSeat:number;currentSeat:number;originalColor:string;currentColor:string;occupied:boolean;style?:StyleProp<ViewStyle>}){
  return <View testID={`capture-capital-${territoryId}`} pointerEvents="none" accessible={false} style={[{position:'absolute',width:40,height:occupied?34:26,overflow:'visible',alignItems:'center'},style]}>
    <Svg testID={`capture-capital-flag-${territoryId}`} width={40} height={occupied?34:26} viewBox={occupied?'0 0 40 34':'0 0 40 26'}>
      <Path d={occupied?'M8 31L12 2':'M12 24V2'} fill="none" stroke="#ffffff" strokeWidth={4} strokeLinecap="round"/>
      <Path d={occupied?'M8 31L12 2':'M12 24V2'} fill="none" stroke="#111111" strokeWidth={2} strokeLinecap="round"/>
      <Path testID={`capture-capital-origin-${territoryId}`} d="M13 3H32L27 9L32 15H13Z" fill={originalColor} stroke="#111111" strokeWidth={1.3} strokeLinejoin="round"/>
      {occupied&&<>
        <Path d="M32 32L22 17" fill="none" stroke="#ffffff" strokeWidth={4} strokeLinecap="round"/>
        <Path d="M32 32L22 17" fill="none" stroke="#111111" strokeWidth={2} strokeLinecap="round"/>
        <Path testID={`capture-capital-occupation-${territoryId}`} d="M22 17L7 18L11 23L7 28L27 25Z" fill={currentColor} stroke="#111111" strokeWidth={1.3} strokeLinejoin="round"/>
        <Circle cx={30} cy={29} r={3} fill="#ffffff" stroke="#111111" strokeWidth={1.2}/>
      </>}
    </Svg>
  </View>;
});
