'use strict';

// Test-only, literal fixture construction. This file deliberately imports no
// game or UI module: the running application/server must validate and evolve it.
const territoryIds=[
  ...Array.from({length:8},(_,index)=>`northreach-${index+1}`),
  ...Array.from({length:6},(_,index)=>`southreach-${index+1}`),
  ...Array.from({length:7},(_,index)=>`westfold-${index+1}`),
  ...Array.from({length:7},(_,index)=>`sunlands-${index+1}`),
  ...Array.from({length:12},(_,index)=>`eastreach-${index+1}`),
  ...Array.from({length:8},(_,index)=>`isleward-${index+1}`),
];
const symbols=['chevron','diamond','circle'];
const card=id=>id>=48?{id,territoryId:null,symbol:'wild'}:{id,territoryId:territoryIds[id],symbol:symbols[id%3]};

function captureState(){
  const territories=Object.fromEntries(territoryIds.map(id=>[id,{owner:'seat_1',troops:1}]));
  territories['northreach-1']={owner:'seat_1',troops:6};
  territories['northreach-2']={owner:'neutral-buffer',troops:1};
  territories['northreach-4']={owner:'seat_1',troops:12};
  territories['northreach-5']={owner:'seat_2',troops:1};
  const seat1=[0,3,6],seat2=[1,2],held=new Set([...seat1,...seat2]);
  return{
    mapId:'globe',players:[
      {actorId:'seat_1',eliminated:false,cards:seat1.map(card)},
      {actorId:'seat_2',eliminated:false,cards:seat2.map(card)},
    ],territories,turnIndex:0,phase:'trade',resumePhase:null,reinforcements:6,pendingOccupation:null,
    conqueredThisTurn:false,fortifiedThisTurn:false,tradeCount:0,cardBonusesThisTurn:0,
    deck:Array.from({length:50},(_,id)=>id).filter(id=>!held.has(id)).map(card),discard:[],
    rngState:4,rngDraws:0,turnNumber:7,winner:null,resignedActors:[],
  };
}

function canonicalEnvelope(){return{gameId:'capture-globe.conquest.v1',rulesVersion:'conquest-1',stateSchemaVersion:'1',data:captureState()};}
function offlineSave(){return{
  version:5,
  sessions:{'capture-globe':{version:1,state:{state:captureState(),seats:[{kind:'human',level:3},{kind:'human',level:3}],held:false}}},
  best:{'2048':0,snake:0},progress2048:null,
  kaleidrift:{stickLayout:'move-left',effects:'full',controlOpacity:'standard'},
  kaleidriftCampaign:{credits:0,highestUnlocked:1,unlockedAttacks:['pulse'],equippedAttack:'pulse',techRanks:{}},
};}

function offlineAiSave(){
  const state=captureState();
  state.territories=Object.fromEntries(territoryIds.map((id,index)=>[id,{
    owner:index%2===0?'seat_1':'seat_2',troops:index%2===0?8:1,
  }]));
  state.phase='attack';state.reinforcements=0;
  return{
    version:5,
    sessions:{'capture-globe':{version:1,state:{
      state,seats:[{kind:'computer',level:5},{kind:'human',level:3}],held:true,
    }}},
    best:{'2048':0,snake:0},progress2048:null,
    kaleidrift:{stickLayout:'move-left',effects:'full',controlOpacity:'standard'},
    kaleidriftCampaign:{credits:0,highestUnlocked:1,unlockedAttacks:['pulse'],equippedAttack:'pulse',techRanks:{}},
  };
}

function cardArtSave(){
  const state=captureState(),seat1=[0,1,2,48],seat2=[3,4],held=new Set([...seat1,...seat2]);
  state.players[0].cards=seat1.map(card);state.players[1].cards=seat2.map(card);
  state.deck=Array.from({length:50},(_,id)=>id).filter(id=>!held.has(id)).map(card);
  return{
    version:5,
    sessions:{'capture-globe':{version:1,state:{state,seats:[{kind:'human',level:3},{kind:'human',level:3}],held:false}}},
    best:{'2048':0,snake:0},progress2048:null,
    kaleidrift:{stickLayout:'move-left',effects:'full',controlOpacity:'standard'},
    kaleidriftCampaign:{credits:0,highestUnlocked:1,unlockedAttacks:['pulse'],equippedAttack:'pulse',techRanks:{}},
  };
}

module.exports={
  canonicalEnvelope,captureState,offlineSave,offlineAiSave,cardArtSave,territoryIds,
  privateCards:{seat1:['Aleut Watch','Prairie North','Great Divide'],seat2:['Polar Shield','Rain Coast']},
  actions:{deploy:'northreach-4',fortifyFrom:'northreach-1',fortifyTo:'northreach-3',attackFrom:'northreach-4',attackTo:'northreach-5'},
};
