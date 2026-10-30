import React from 'react';
import {StyleSheet,View} from 'react-native';
import {Copy} from '../../components/ui';

type Phase='capital-setup'|'defend'|'setup-claim'|'setup-reinforce'|'commander-setup'|'commander-replace'|'trade'|'deploy'|'attack'|'occupy'|'fortify'|'completed';
/** A status display, never a shortcut past a mandatory phase. */
export function CaptureTurnStrip({phase,reinforcements,compact=false,reason,tradeRequired=false}:{tradeRequired?:boolean;phase:Phase;reinforcements:number;compact?:boolean;reason?:string}){
 const steps:{phase:Phase;label:string}[]=[...(phase==='trade'?[{phase:'trade' as const,label:tradeRequired?'Trade required':'Cards'}]:[]),{phase:'deploy',label:phase==='deploy'?`Deploy: ${reinforcements} left`:'Deploy'},{phase:'attack',label:'Attack'},...(phase==='occupy'?[{phase:'occupy' as const,label:'Occupy required'}]:[]),{phase:'fortify',label:'Fortify'}];
 if(phase==='setup-claim'||phase==='setup-reinforce')return <Copy testID="capture-turn-strip" style={styles.active}>{phase==='setup-claim'?'Classic setup · Claim territories':'Classic setup · Place starting troops'}</Copy>;
 if(phase==='commander-setup'||phase==='commander-replace')return <Copy testID="capture-turn-strip" style={styles.active}>{phase==='commander-setup'?'Place your starting commanders':'Place one replacement commander'}</Copy>;
 if(phase==='capital-setup')return <Copy testID="capture-turn-strip" style={styles.active}>Choose your permanent capital</Copy>;
 if(phase==='defend')return <Copy testID="capture-turn-strip" style={styles.active}>Defense response · Choose a tactical card or continue</Copy>;
 if(phase==='completed')return <Copy testID="capture-turn-strip" style={styles.text}>Match complete</Copy>;
 return <View testID="capture-turn-strip" accessibilityLabel={`Turn phases: ${steps.map(step=>`${step.label}${step.phase===phase?' (current)':''}`).join(', ')}`} style={[styles.strip,compact&&styles.compact]}><View style={styles.steps}>{steps.map((step,index)=><React.Fragment key={step.phase}>{index>0&&<Copy style={styles.arrow}>›</Copy>}<Copy testID={`capture-phase-${step.phase}`} style={[styles.text,step.phase===phase&&styles.active]}>{step.label}</Copy></React.Fragment>)}</View>{reason&&<Copy numberOfLines={2} style={styles.reason}>{reason}</Copy>}</View>;
}
const styles=StyleSheet.create({strip:{gap:2,paddingVertical:3},compact:{backgroundColor:'#f5f0e1ed',borderRadius:8,paddingHorizontal:7},steps:{flexDirection:'row',flexWrap:'wrap',alignItems:'center',gap:4},text:{fontSize:11,lineHeight:15,color:'#44524d'},active:{fontWeight:'900',color:'#173f37',textDecorationLine:'underline'},arrow:{fontSize:11,color:'#53605a'},reason:{fontSize:11,lineHeight:14,color:'#53605a'}});
