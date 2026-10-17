import { validateCaptureState, type CaptureAiLevel, type CaptureState } from '@little-game-hub/game-capture-globe';
import type { GameSessionCodec } from '../session';

export interface CaptureSeatOption { readonly kind:'human'|'computer'; readonly level:CaptureAiLevel }
export interface CaptureSavedGame { readonly state:CaptureState; readonly seats:readonly CaptureSeatOption[]; readonly held:boolean }
function record(value:unknown):value is Record<string,unknown>{return typeof value==='object'&&value!==null&&!Array.isArray(value);}

export const captureGlobeSessionCodec:GameSessionCodec<CaptureSavedGame>={
  id:'capture-globe',version:1,
  decode(value){
    if(!record(value)||Object.keys(value).some(key=>!['state','seats','held'].includes(key))||!Array.isArray(value.seats)||value.seats.length<2||value.seats.length>8||typeof value.held!=='boolean')return null;
    const checked=validateCaptureState(value.state);if(!checked.valid||checked.state.players.length!==value.seats.length)return null;
    const seats:CaptureSeatOption[]=[];
    for(const seat of value.seats){if(!record(seat)||Object.keys(seat).some(key=>!['kind','level'].includes(key))||!['human','computer'].includes(String(seat.kind))
      ||!Number.isInteger(seat.level)||Number(seat.level)<1||Number(seat.level)>5)return null;seats.push({kind:seat.kind as CaptureSeatOption['kind'],level:seat.level as CaptureAiLevel});}
    return{state:checked.state,seats,held:value.held};
  },
};
