import React,{useState} from 'react';
import {View,TextInput,Switch} from 'react-native';
import {CAPTURE_MAX_TROOPS,getCaptureMap,type CaptureAction,type CaptureMapId,type CaptureTerritoryState} from '@little-game-hub/game-capture-globe';
import {Button,Copy} from '../../components/ui';
/** Selection is a draft only. The caller and engine revalidate before consuming a card. */
export function CaptureForcedMarch({mapId,territories,hint,disabled=false,onConfirm}:{mapId:CaptureMapId;territories:Readonly<Record<string,CaptureTerritoryState>>;hint:{cardIds:readonly number[];sources:readonly {id:string;targets:readonly string[]}[]}|undefined;disabled?:boolean;onConfirm:(action:CaptureAction)=>void}){
 const [from,setFrom]=useState(''),[to,setTo]=useState(''),[troops,setTroops]=useState(1),[moveCommander,setMoveCommander]=useState(false);
 const name=(id:string)=>getCaptureMap(mapId).territories.find(item=>item.id===id)?.name??id;
 const source=hint?.sources.find(item=>item.id===from),target=source?.targets.includes(to)?territories[to]:undefined;
 const max=source&&target?Math.min((territories[from]?.troops??1)-1,CAPTURE_MAX_TROOPS-target.troops):0;
 const cardId=hint?.cardIds[0];const legal=cardId!==undefined&&!!source&&!!target&&troops>=1&&troops<=max&&Number.isInteger(troops)&&(!moveCommander||!!territories[from]?.commander&&!target.commander);
 return <View style={{gap:8}}><Copy>Play one Forced March during your attack phase, once per turn. Move between adjacent friendly territories and leave at least one troop behind. Normal fortification stays available.</Copy>{!hint&&<Copy>No legal Forced March is available now.</Copy>}
 {hint&&<><Copy>Choose source</Copy>{hint.sources.map(item=><Button key={item.id} label={`From ${name(item.id)}`} secondary={from!==item.id} disabled={disabled} onPress={()=>{setFrom(item.id);setTo('');setTroops(1);setMoveCommander(false);}}/>)}{source&&<><Copy>Choose adjacent destination</Copy>{source.targets.map(id=><Button key={id} label={`To ${name(id)}`} secondary={to!==id} disabled={disabled} onPress={()=>{setTo(id);setTroops(1);setMoveCommander(false);}}/>)}</>}
 {target&&<><Copy>Troops to march · 1–{max}</Copy><TextInput accessibilityLabel="Forced March troop amount" keyboardType="number-pad" value={String(troops)} editable={!disabled} onChangeText={text=>{if(/^\d+$/.test(text))setTroops(Math.max(1,Math.min(max,Number(text))));}}/>{territories[from]?.commander&&<><Switch accessibilityLabel="Move commander with Forced March" disabled={disabled||!!target.commander} value={moveCommander} onValueChange={setMoveCommander}/><Copy>{target.commander?'Destination already has a commander; leave this commander behind.':'Move the commander with these troops if selected.'}</Copy></>}<Copy>{(territories[from]?.troops??0)-troops} troops stay behind; {target.troops+troops} will occupy the destination.</Copy></>}
 <Button label="Play Forced March" disabled={disabled||!legal} onPress={()=>{if(!disabled&&legal&&cardId!==undefined)onConfirm({type:'forced-march',cardId,from,to,troops,...(moveCommander?{moveCommander:true}:{})});}}/></>}
 </View>;
}
