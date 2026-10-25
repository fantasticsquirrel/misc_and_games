'use strict';
// Independent classic-board lifecycle fixture. Names/order match the published map
// contract, but this file imports no engine, map, or UI implementation.
const territoryIds=['alaska','northwest-territory','greenland','alberta','ontario','quebec','western-united-states','eastern-united-states','central-america','venezuela','peru','brazil','argentina','iceland','scandinavia','great-britain','northern-europe','western-europe','southern-europe','ukraine','north-africa','egypt','east-africa','congo','south-africa','madagascar','ural','siberia','yakutsk','kamchatka','irkutsk','mongolia','japan','afghanistan','china','middle-east','india','siam','indonesia','new-guinea','western-australia','eastern-australia'];
const symbols=['chevron','diamond','circle'];
const card=id=>id>=42?{id,territoryId:null,symbol:'wild'}:{id,territoryId:territoryIds[id],symbol:symbols[id%3]};
function captureState(){
 const territories=Object.fromEntries(territoryIds.map(id=>[id,{owner:'seat_1',troops:1}]));
 territories.alaska={owner:'seat_1',troops:6};
 territories['northwest-territory']={owner:'neutral-buffer',troops:1};
 territories.ontario={owner:'seat_1',troops:12};
 territories.greenland={owner:'seat_2',troops:1};
 const seat1=[0,3,6],seat2=[1,2],held=new Set([...seat1,...seat2]);
 return{mapId:'earth-classic-v1',players:[{actorId:'seat_1',eliminated:false,cards:seat1.map(card)},{actorId:'seat_2',eliminated:false,cards:seat2.map(card)}],territories,turnIndex:0,phase:'trade',resumePhase:null,reinforcements:6,pendingOccupation:null,conqueredThisTurn:false,fortifiedThisTurn:false,tradeCount:0,cardBonusesThisTurn:0,deck:Array.from({length:44},(_,id)=>id).filter(id=>!held.has(id)).map(card),discard:[],rngState:4,rngDraws:0,turnNumber:7,winner:null,resignedActors:[]};
}
function offlineSave(){return{version:5,sessions:{'capture-globe':{version:1,state:{state:captureState(),seats:[{kind:'human',level:3},{kind:'human',level:3}],held:false}}},best:{'2048':0,snake:0},progress2048:null,kaleidrift:{stickLayout:'move-left',effects:'full',controlOpacity:'standard'},kaleidriftCampaign:{credits:0,highestUnlocked:1,unlockedAttacks:['pulse'],equippedAttack:'pulse',techRanks:{}}};}
function offlineAiSave(){const save=offlineSave(),game=save.sessions['capture-globe'].state;game.state.territories=Object.fromEntries(territoryIds.map((id,index)=>[id,{owner:index%2===0?'seat_1':'seat_2',troops:index%2===0?8:1}]));game.state.phase='attack';game.state.reinforcements=0;game.seats[0]={kind:'computer',level:5};game.held=true;return save;}
module.exports={captureState,offlineSave,offlineAiSave,territoryIds,privateCards:{seat1:['Alaska','Alberta','Western United States'],seat2:['Northwest Territory','Greenland']},actions:{deploy:'ontario',fortifyFrom:'alaska',fortifyTo:'alberta',attackFrom:'ontario',attackTo:'greenland'}};
