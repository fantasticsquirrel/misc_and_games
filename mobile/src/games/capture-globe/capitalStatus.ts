/** Public territory status only. Capital identity survives conquest and recapture. */
export function captureCapitalStatus(
  capitals: Readonly<Record<string,string>> | undefined,
  players: readonly string[],
  territoryId: string,
  currentOwner: string,
): {originalOwner:string;originalSeat:number;currentSeat:number;occupied:boolean;label:string} | null {
  const originalOwner=Object.keys(capitals??{}).find(actor=>capitals?.[actor]===territoryId);
  if(originalOwner===undefined)return null;
  const originalSeat=players.indexOf(originalOwner),currentSeat=players.indexOf(currentOwner);
  const original=originalSeat<0?'original player':`Player ${originalSeat+1}`;
  const holder=currentOwner==='unclaimed'?'unclaimed':currentSeat<0?'Neutral':`Player ${currentSeat+1}`;
  const occupied=currentOwner!==originalOwner;
  return {originalOwner,originalSeat,currentSeat,occupied,label:occupied
    ?`Occupied capital · Original owner: ${original} · Held by: ${holder}`
    :`Capital · Original owner: ${original} · Held by: ${holder}`};
}
