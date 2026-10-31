import type {CaptureMapStyle} from './mapStyleTheme';

/** WCAG relative luminance; choosing the larger of the black/white ratios gives >=4.58:1. */
export function captureBadgeTextColor(background:string):'#000000'|'#ffffff'{
  const hex=background.replace('#','');
  const normalized=hex.length===3?hex.split('').map(c=>c+c).join(''):hex;
  if(!/^[\da-f]{6}$/i.test(normalized))return '#ffffff';
  const channels=[0,2,4].map(index=>{const s=parseInt(normalized.slice(index,index+2),16)/255;return s<=.04045?s/12.92:((s+.055)/1.055)**2.4;});
  const luminance=channels[0]!*.2126+channels[1]!*.7152+channels[2]!*.0722;
  return (luminance+.05)/.05>=1.05/(luminance+.05)?'#000000':'#ffffff';
}

/** Screen-pixel metrics, never divided by camera zoom or rendered under a scaled ancestor. */
export function captureArmyBadgeMetrics(size:number,ownerLabel:string,troops:number,style:CaptureMapStyle){
  const large=size>=34,ownerFont=large?11:8,troopFont=large?15:11;
  const ownerLine=large?14:10,troopLine=large?18:14;
  const height=Math.max(size,ownerLine+troopLine+6);
  // Conservative bold digit advances plus shape-safe horizontal gutters. Long counts grow
  // the badge into a capsule/wide hexagon rather than shrinking or truncating exact totals.
  const horizontalGutter=style==='night-command'?16:12;
  const width=Math.ceil(Math.max(height,ownerLabel.length*ownerFont*.8+horizontalGutter,String(troops).length*troopFont*.8+horizontalGutter));
  return {width,height,ownerFont,troopFont,ownerLine,troopLine};
}
