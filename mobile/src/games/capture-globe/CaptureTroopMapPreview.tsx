import React from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { captureGeometryPath, getCaptureMap, type CaptureMapId, type CaptureTerritoryState } from '@little-game-hub/game-capture-globe';
import { Copy } from '../../components/ui';

/** Small, noninteractive map details stay visible inside the confirmation dialog. */
export function CaptureTroopMapPreview({mapId,territories,troopPreviews,compact=false}:{mapId:CaptureMapId;territories:Readonly<Record<string,CaptureTerritoryState>>;troopPreviews:Readonly<Record<string,number>>;compact?:boolean}){
  const map=getCaptureMap(mapId),items=map.territories.filter(territory=>Number.isSafeInteger(troopPreviews[territory.id])&&troopPreviews[territory.id]!>=0&&territories[territory.id]);
  if(!items.length)return null;
  return <View testID="capture-dialog-map-preview" style={styles.row}>{items.map(territory=>{
    const points=territory.geometry.flatMap(polygon=>polygon.outer),minX=Math.min(...points.map(point=>point.x)),maxX=Math.max(...points.map(point=>point.x)),minY=Math.min(...points.map(point=>point.y)),maxY=Math.max(...points.map(point=>point.y)),width=Math.max(1,maxX-minX),height=Math.max(1,maxY-minY),padding=Math.max(width,height)*.08;
    const before=territories[territory.id]!.troops,after=troopPreviews[territory.id]!,remaining=after<before;
    return <View key={territory.id} testID={`capture-dialog-map-preview-${territory.id}`} accessible accessibilityLabel={`${territory.name}: ${before} troops now, ${after} ${remaining?'left behind':'troops'} after confirmation`} style={[styles.item,compact&&{padding:4,minHeight:48,flexDirection:'row',gap:4}]}>
      <Svg accessible={false} pointerEvents="none" width={compact?28:'100%'} height={compact?28:58} viewBox={`${minX-padding} ${minY-padding} ${width+2*padding} ${height+2*padding}`}>
        <Path d={captureGeometryPath(territory.displayGeometry ?? territory.geometry)} fill={map.regions.find(region=>region.id===territory.regionId)!.color} fillRule="evenodd" stroke="#fff1a8" strokeWidth={Math.max(width,height)/50}/>
      </Svg>
      <View style={compact?{flex:1,minWidth:0}:undefined}><Copy accessible={false} numberOfLines={1} style={styles.name}>{territory.name}</Copy>
      <Copy accessible={false} style={styles.count}>{before} → {after}{remaining?' left':''}</Copy></View>
    </View>;
  })}</View>;
}
const styles=StyleSheet.create({row:{flexDirection:'row',gap:8},item:{flex:1,minWidth:0,borderWidth:1,borderColor:'#5e7165',borderRadius:8,padding:5,backgroundColor:'#18312f',alignItems:'center'},name:{fontSize:12,lineHeight:16,color:'#fff7d2'},count:{fontSize:15,lineHeight:20,fontWeight:'800',color:'#fff1a8'}});
