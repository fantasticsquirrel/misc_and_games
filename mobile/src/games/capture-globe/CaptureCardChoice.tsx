import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import type { CaptureCard } from '@little-game-hub/game-capture-globe';
import { Copy } from '../../components/ui';

type CaptureCardSymbol=CaptureCard['symbol'];

const symbolNames:Record<CaptureCardSymbol,string>={
  chevron:'Field command',
  diamond:'Armored corps',
  circle:'Signal battery',
  wild:'Wild command',
};

function ChevronMark(){return <View testID="capture-card-art-chevron" style={styles.mark}>
  {[0,1].map(row=><View key={row} style={[styles.chevronRow,{top:13+row*16}]}><View style={[styles.chevronArm,styles.chevronLeft]}/><View style={[styles.chevronArm,styles.chevronRight]}/></View>)}
</View>;}

function DiamondMark(){return <View testID="capture-card-art-diamond" style={styles.mark}>
  <View style={styles.diamondOuter}/><View style={styles.diamondInner}/><View style={styles.diamondStripe}/>
</View>;}

function CircleMark(){return <View testID="capture-card-art-circle" style={styles.mark}>
  <View style={styles.scopeRing}/><View style={styles.scopeCore}/><View style={styles.scopeHorizontal}/><View style={styles.scopeVertical}/>
</View>;}

function WildMark(){return <View testID="capture-card-art-wild" style={styles.mark}>
  <View style={[styles.wildRay,styles.wildVertical]}/><View style={[styles.wildRay,styles.wildHorizontal]}/><View style={[styles.wildRay,styles.wildForward]}/><View style={[styles.wildRay,styles.wildBack]}/><View style={styles.wildCore}/>
</View>;}

function CaptureCardMark({symbol}:{symbol:CaptureCardSymbol}){
  if(symbol==='chevron')return <ChevronMark/>;
  if(symbol==='diamond')return <DiamondMark/>;
  if(symbol==='circle')return <CircleMark/>;
  return <WildMark/>;
}

export function CaptureCardChoice({symbol,name,selected,onPress,compact=false}:{symbol:CaptureCardSymbol;name:string;selected:boolean;onPress:()=>void;compact?:boolean}){
  const label=`${symbol} · ${name}`;
  return <Pressable accessibilityRole="radio" accessibilityLabel={label} accessibilityState={{checked:selected}} onPress={onPress}
    style={[styles.card,compact&&styles.compactCard,selected&&styles.cardSelected]}>
    <View style={[styles.artPanel,compact&&styles.compactArt]}><View style={[styles.artFrame,compact&&styles.compactFrame]}><View style={compact&&styles.compactMark}><CaptureCardMark symbol={symbol}/></View></View>{!compact&&<Copy maxFontSizeMultiplier={1.2} style={styles.artCaption}>{symbolNames[symbol]}</Copy>}</View>
    <View style={[styles.copy,compact&&styles.compactCopy]}>{!compact&&<Copy maxFontSizeMultiplier={1.3} style={styles.kicker}>ATLAS COMMAND // {String(symbol==='wild'?'00':symbol==='chevron'?'01':symbol==='diamond'?'02':'03')}</Copy>}
      <Copy style={[styles.name,compact&&styles.compactName]}>{name}</Copy><Copy style={styles.symbol}>{symbol.toUpperCase()}</Copy></View>
    <View accessible={false} style={[styles.selection,compact&&styles.compactSelection,selected&&styles.selectionSelected]}><Copy allowFontScaling={false} style={styles.selectionText}>{selected?'✓':'+'}</Copy></View>
  </Pressable>;
}

const ink='#24302b',paper='#f5f0e1',rust='#a44a3c',olive='#67724c',gold='#b69a57';
const styles=StyleSheet.create({
  card:{minHeight:104,flexDirection:'row',alignItems:'stretch',overflow:'hidden',borderWidth:2,borderColor:ink,borderRadius:12,backgroundColor:paper},
  compactCard:{minHeight:56,minWidth:130},compactArt:{width:38,paddingVertical:4},compactFrame:{width:32,height:32,borderRadius:16},compactMark:{transform:[{scale:.55}]},compactCopy:{gap:0,paddingHorizontal:6,paddingVertical:4},compactName:{fontSize:14,lineHeight:18},compactSelection:{width:22},
  cardSelected:{borderWidth:3,borderColor:olive,backgroundColor:'#dde3ce'},
  artPanel:{width:92,alignItems:'center',justifyContent:'center',gap:3,paddingVertical:8,borderRightWidth:1,borderRightColor:ink,backgroundColor:'#ded5b9'},
  artFrame:{width:62,height:62,alignItems:'center',justifyContent:'center',borderWidth:1,borderColor:ink,borderRadius:31,backgroundColor:'#e8dfc7'},
  artCaption:{fontSize:9,lineHeight:11,fontWeight:'900',letterSpacing:.6,textAlign:'center',textTransform:'uppercase',color:ink},
  mark:{width:52,height:52,alignItems:'center',justifyContent:'center'},
  chevronRow:{position:'absolute',left:9,width:34,height:14},chevronArm:{position:'absolute',top:3,width:22,height:7,borderRadius:2,backgroundColor:rust},chevronLeft:{left:0,transform:[{rotate:'28deg'}]},chevronRight:{right:0,transform:[{rotate:'-28deg'}]},
  diamondOuter:{position:'absolute',width:34,height:34,transform:[{rotate:'45deg'}],borderWidth:3,borderColor:ink,backgroundColor:gold},diamondInner:{position:'absolute',width:14,height:14,transform:[{rotate:'45deg'}],borderWidth:2,borderColor:paper,backgroundColor:rust},diamondStripe:{position:'absolute',width:45,height:5,transform:[{rotate:'-45deg'}],backgroundColor:ink},
  scopeRing:{position:'absolute',width:38,height:38,borderRadius:19,borderWidth:5,borderColor:olive},scopeCore:{position:'absolute',width:10,height:10,borderRadius:5,backgroundColor:rust},scopeHorizontal:{position:'absolute',width:48,height:3,backgroundColor:ink},scopeVertical:{position:'absolute',width:3,height:48,backgroundColor:ink},
  wildRay:{position:'absolute',width:8,height:46,borderRadius:3,backgroundColor:gold},wildVertical:{transform:[{rotate:'0deg'}]},wildHorizontal:{transform:[{rotate:'90deg'}]},wildForward:{transform:[{rotate:'45deg'}]},wildBack:{transform:[{rotate:'-45deg'}]},wildCore:{width:18,height:18,transform:[{rotate:'45deg'}],borderWidth:3,borderColor:paper,backgroundColor:rust},
  copy:{flex:1,minWidth:0,justifyContent:'center',gap:4,paddingHorizontal:12,paddingVertical:10},kicker:{fontSize:9,lineHeight:12,fontWeight:'900',letterSpacing:.8,color:'#6b5740'},name:{fontSize:17,lineHeight:21,fontWeight:'900',color:ink},symbol:{fontSize:11,lineHeight:14,fontWeight:'800',letterSpacing:1.2,color:olive},
  selection:{width:34,alignItems:'center',justifyContent:'center',borderLeftWidth:1,borderLeftColor:ink,backgroundColor:'#e8dfc7'},selectionSelected:{backgroundColor:olive},selectionText:{fontSize:20,lineHeight:24,fontWeight:'900',color:ink},
});
