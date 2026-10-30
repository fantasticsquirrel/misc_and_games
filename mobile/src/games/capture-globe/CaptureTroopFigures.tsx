import React,{memo,useMemo} from 'react';
import Svg,{G,Path,Rect,Text as SvgText} from 'react-native-svg';
import {TROOP_FIGURE_PARTS,troopDisplayLayout,type TroopFigureKind} from './troopFigures';
const INK='#17221d',CREAM='#fff2d1';

/** Decorative only: the territory's existing accessible numeric marker remains authoritative. */
export const CaptureTroopFigures=memo(function CaptureTroopFigures({troops,color,size=24,testID='capture-troop-figures'}:{troops:number;color:string;size?:number;testID?:string}){
  const layout=useMemo(()=>troopDisplayLayout(troops,size),[troops,size]);
  if(!layout.figures.length)return null;
  return <Svg testID={testID} width={layout.width} height={layout.height} viewBox={`0 0 ${layout.width} ${layout.height}`} pointerEvents="none" accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
    {layout.figures.map((figure,index)=><G key={`${figure.kind}-${index}`} testID={`troop-figure-${figure.kind}`} translateX={figure.x} translateY={figure.y}>
      <G scale={layout.size/40}>
        {TROOP_FIGURE_PARTS[figure.kind].map((part,partIndex)=><Path key={partIndex} d={part.path} fill={part.paint==='owner'?color:part.paint==='cream'?CREAM:INK} stroke={part.stroke?INK:undefined} strokeWidth={part.stroke?1.4:0} strokeLinejoin="round" strokeLinecap="round"/>)}
      </G>
      {figure.badge&&<G testID="troop-figure-multiplier">
        <Rect x={0} y={layout.size*.94} width={layout.size} height={layout.size*.33} rx={layout.size*.09} fill={INK} stroke={CREAM} strokeWidth={layout.size*.7/24}/>
        <SvgText x={layout.size/2} y={layout.size*1.2} textAnchor="middle" fontWeight="800" fill={CREAM} fontSize={Math.min(layout.size*.27,layout.size*.85/(figure.badge.length*.62))}>{figure.badge}</SvgText>
      </G>}
    </G>)}
  </Svg>;
});
export type {TroopFigureKind};
