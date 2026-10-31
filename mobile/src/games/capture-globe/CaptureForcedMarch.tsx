import React,{useState} from 'react';
import {View,TextInput,Switch,ScrollView,StyleSheet} from 'react-native';
import {CAPTURE_MAX_TROOPS,getCaptureMap,type CaptureAction,type CaptureMapId,type CaptureTerritoryState} from '@little-game-hub/game-capture-globe';
import {Button,Copy} from '../../components/ui';
/** Selection is a draft only. The caller and engine revalidate before consuming a card. */
export function CaptureForcedMarch({mapId,territories,hint,disabled=false,onConfirm}:{
 mapId:CaptureMapId;
 territories:Readonly<Record<string,CaptureTerritoryState>>;
 hint:{cardIds:readonly number[];sources:readonly {id:string;targets:readonly string[]}[]}|undefined;
 disabled?:boolean;onConfirm:(action:CaptureAction)=>void
}){
 const [from,setFrom]=useState(''),[to,setTo]=useState(''),[troops,setTroops]=useState(1),[moveCommander,setMoveCommander]=useState(false);
 const [choosing,setChoosing]=useState<'source'|'target'|null>('source');
 const name=(id:string)=>getCaptureMap(mapId).territories.find(item=>item.id===id)?.name??id;
 const source=hint?.sources.find(item=>item.id===from),target=source?.targets.includes(to)?territories[to]:undefined;
 const max=source&&target?Math.min((territories[from]?.troops??1)-1,CAPTURE_MAX_TROOPS-target.troops):0;
 const cardId=hint?.cardIds[0];
 const legal=cardId!==undefined&&!!source&&!!target&&troops>=1&&troops<=max&&Number.isInteger(troops)&&(!moveCommander||!!territories[from]?.commander&&!target.commander);
 // Derive missing stages from live legality hints as well as the local draft.
 const stage=!source?'source':!target?'target':choosing;
 return <View style={styles.content}>
  <Copy>Adjacent friendly territories · once per turn</Copy>
  {!hint&&<Copy>No legal Forced March is available now.</Copy>}
  {hint&&<>
   <View style={styles.route}>
    <View style={styles.routeItem}><Button label={source?`Change source: ${name(from)}`:'Choose source'} secondary disabled={disabled||!source} onPress={()=>setChoosing(stage==='source'?null:'source')}/></View>
    <View style={styles.routeItem}><Button label={target?`Change destination: ${name(to)}`:'Choose destination'} secondary disabled={disabled||!source} onPress={()=>setChoosing(stage==='target'?null:'target')}/></View>
   </View>
   {stage==='source'&&<ScrollView style={styles.choices} contentContainerStyle={styles.choiceContent} nestedScrollEnabled accessibilityLabel="Forced March sources">
    {hint.sources.map(item=><Button key={item.id} label={`From ${name(item.id)}`} secondary disabled={disabled} onPress={()=>{setFrom(item.id);setTo('');setTroops(1);setMoveCommander(false);setChoosing('target');}}/>)}
   </ScrollView>}
   {stage==='target'&&source&&<ScrollView style={styles.choices} contentContainerStyle={styles.choiceContent} nestedScrollEnabled accessibilityLabel="Forced March destinations">
    {source.targets.map(id=><Button key={id} label={`To ${name(id)}`} secondary disabled={disabled} onPress={()=>{setTo(id);setTroops(1);setMoveCommander(false);setChoosing(null);}}/>)}
   </ScrollView>}
   {target&&stage===null&&<>
    <View style={styles.amount}>
     <Copy style={styles.amountLabel}>Troops · 1–{max}</Copy>
     <Button label="−" secondary disabled={disabled||troops<=1} onPress={()=>setTroops(value=>Math.max(1,value-1))}/>
     <TextInput style={styles.input} accessibilityLabel="Forced March troop amount" keyboardType="number-pad" value={String(troops)} editable={!disabled} onChangeText={text=>{if(/^\d+$/.test(text))setTroops(Math.max(1,Math.min(max,Number(text))));}}/>
     <Button label="+" secondary disabled={disabled||troops>=max} onPress={()=>setTroops(value=>Math.min(max,value+1))}/>
    </View>
    {territories[from]?.commander&&<View style={styles.commander}>
     <Copy style={styles.amountLabel}>{target.commander?'Commander stays (destination occupied)':'Move commander'}</Copy>
     <Switch accessibilityLabel="Move commander with Forced March" disabled={disabled||!!target.commander} value={moveCommander} onValueChange={setMoveCommander}/>
    </View>}
    <Copy>{(territories[from]?.troops??0)-troops} stay · {target.troops+troops} at destination</Copy>
   </>}
   <Button label="Play Forced March" disabled={disabled||!legal||stage!==null} onPress={()=>{if(!disabled&&legal&&stage===null&&cardId!==undefined)onConfirm({type:'forced-march',cardId,from,to,troops,...(moveCommander?{moveCommander:true}:{})});}}/>
  </>}
 </View>;
}
const styles=StyleSheet.create({
 content:{gap:6},route:{flexDirection:'row',flexWrap:'wrap',gap:6},routeItem:{flex:1,minWidth:130},
 choices:{maxHeight:156},choiceContent:{gap:4},amount:{flexDirection:'row',alignItems:'center',flexWrap:'wrap',gap:6},amountLabel:{flex:1,minWidth:90},
 input:{minHeight:48,minWidth:52,paddingHorizontal:8,borderWidth:1,borderColor:'#6b5740',borderRadius:8,fontSize:18,textAlign:'center',color:'#24302b'},commander:{flexDirection:'row',alignItems:'center',gap:8},
});
