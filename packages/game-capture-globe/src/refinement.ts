import type { CapturePoint } from './types.js';

export interface CaptureRefinementOptions {
  readonly seed:string;
  readonly targetSegmentLength?:number;
  readonly maximumOffset?:number;
}

type Outline={readonly id:string;readonly points:readonly CapturePoint[]};

function pointKey(point:CapturePoint):string{return`${point.x.toFixed(6)},${point.y.toFixed(6)}`;}
function edgeKey(left:CapturePoint,right:CapturePoint):string{const a=pointKey(left),b=pointKey(right);return a<b?`${a}|${b}`:`${b}|${a}`;}
function hash(value:string):number{let result=2166136261;for(let index=0;index<value.length;index+=1){result^=value.charCodeAt(index);result=Math.imul(result,16777619);}return result>>>0;}
function unit(value:string):number{return(hash(value)/0xffffffff)*2-1;}

/**
 * Adds bounded organic detail while building every undirected edge once.
 * A peer using the reverse edge receives the exact reversed chain, so shared
 * borders cannot drift, overlap, or open a gap.
 */
export function refineCaptureOutlines<T extends Outline>(outlines:readonly T[],options:CaptureRefinementOptions):Array<T&{points:CapturePoint[]}>{
  const target=options.targetSegmentLength??15,maximumOffset=options.maximumOffset??3,chains=new Map<string,CapturePoint[]>();
  const chainFor=(left:CapturePoint,right:CapturePoint):CapturePoint[]=>{const key=edgeKey(left,right),known=chains.get(key);if(known)return pointKey(known[0]!)===pointKey(left)?known:[...known].reverse();
    const forward=pointKey(left)<pointKey(right),start=forward?left:right,end=forward?right:left,distance=Math.hypot(end.x-start.x,end.y-start.y),steps=Math.max(2,Math.ceil(distance/target)),normalX=-(end.y-start.y)/distance,normalY=(end.x-start.x)/distance,amplitude=Math.min(maximumOffset,distance*.065),canonical:CapturePoint[]=[];
    for(let step=0;step<=steps;step+=1){const portion=step/steps;if(step===0)canonical.push({...start});else if(step===steps)canonical.push({...end});else{const noise=unit(`${options.seed}:${key}:${step}`),wave=Math.sin(Math.PI*portion),offset=amplitude*wave*(noise*.72+Math.sin(portion*Math.PI*3+unit(`${key}:phase`))*.28);canonical.push({x:Number((start.x+(end.x-start.x)*portion+normalX*offset).toFixed(4)),y:Number((start.y+(end.y-start.y)*portion+normalY*offset).toFixed(4))});}}
    chains.set(key,canonical);return forward?canonical:[...canonical].reverse();};
  return outlines.map(outline=>{const points:CapturePoint[]=[];for(let index=0;index<outline.points.length;index+=1){const chain=chainFor(outline.points[index]!,outline.points[(index+1)%outline.points.length]!);points.push(...chain.slice(0,-1));}return{...outline,points};});
}

export function captureSharedEdgeKey(left:CapturePoint,right:CapturePoint):string{return edgeKey(left,right);}
