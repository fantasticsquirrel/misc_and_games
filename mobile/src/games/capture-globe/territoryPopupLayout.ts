export type TerritoryPopupAction='deploy'|'attack'|'fortify';
export const TERRITORY_ACTION_LABELS={deploy:'Deploy',attack:'Attack',fortify:'Fortify'} as const;
export const TERRITORY_ACTION_ICONS={deploy:'+',attack:'⚔',fortify:'➜'} as const;
export const TERRITORY_ACTION_SIZE={width:76,height:64} as const;
/** Screen-space arc, kept outside the troop marker. Tiny viewports use Actions instead. */
export function territoryPopupLayout(anchor:{x:number;y:number},viewport:{width:number;height:number},count:number):{left:number;top:number}[]|null {
  if(count<1||count>3||anchor.x<0||anchor.y<0||anchor.x>viewport.width||anchor.y>viewport.height)return null;
  const {width,height}=TERRITORY_ACTION_SIZE,gap=6,margin=6,clearance=28;
  const total=count*width+(count-1)*gap;
  const left=Math.max(margin,Math.min(viewport.width-margin-total,anchor.x-total/2));
  const arc=(below:boolean)=>Array.from({length:count},(_,i)=>({left:left+i*(width+gap),top:below?anchor.y+clearance+Math.abs(i-(count-1)/2)*8:anchor.y-clearance-height-Math.abs(i-(count-1)/2)*8}));
  const candidates=[arc(false),arc(true)];
  if(count===1)candidates.push([{left:anchor.x+clearance,top:Math.max(margin,Math.min(viewport.height-margin-height,anchor.y-height/2))}],[{left:anchor.x-clearance-width,top:Math.max(margin,Math.min(viewport.height-margin-height,anchor.y-height/2))}]);
  return candidates.find(items=>items.every(p=>p.left>=margin&&p.top>=margin&&p.left+width<=viewport.width-margin&&p.top+height<=viewport.height-margin))??null;
}
