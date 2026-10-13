import type { CapturePoint } from './types.js';

export interface CaptureRefinementOptions {
  readonly seed:string;
  readonly targetSegmentLength?:number;
  readonly maximumOffset?:number;
}

export interface CaptureIslandCoastOptions {
  readonly seed:string;
  readonly mapWidth:number;
  readonly mapHeight:number;
  readonly desiredRadius?:number;
  readonly clearance?:number;
  readonly margin?:number;
  readonly samples?:number;
}

type Outline={readonly id:string;readonly points:readonly CapturePoint[]};

function pointKey(point:CapturePoint):string{return`${point.x.toFixed(6)},${point.y.toFixed(6)}`;}
function edgeKey(left:CapturePoint,right:CapturePoint):string{const a=pointKey(left),b=pointKey(right);return a<b?`${a}|${b}`:`${b}|${a}`;}
function hash(value:string):number{let result=2166136261;for(let index=0;index<value.length;index+=1){result^=value.charCodeAt(index);result=Math.imul(result,16777619);}return result>>>0;}
function unit(value:string):number{return(hash(value)/0xffffffff)*2-1;}
function scalar(value:string):number{return hash(value)/0xffffffff;}
function rounded(value:number):number{return Number(value.toFixed(4));}

const TAU=Math.PI*2;

/**
 * Builds one smooth, star-shaped fictional island from low-frequency radial
 * coast features. Broad seed-driven bays and headlands define the silhouette;
 * smaller Fourier terms add a second detail scale without per-edge jitter.
 *
 * The final radius is capped by every other marker, the map bounds, and the
 * requested design radius. Because each island fits inside that spacing-safe
 * circle, separately generated islands cannot overlap. The marker itself is
 * the radial origin and therefore remains strictly inside the coast.
 */
export function buildCaptureIslandCoast(id:string,center:CapturePoint,allCenters:readonly CapturePoint[],options:CaptureIslandCoastOptions):CapturePoint[]{
  if(!Number.isFinite(center.x)||!Number.isFinite(center.y)||!Number.isFinite(options.mapWidth)||!Number.isFinite(options.mapHeight)||options.mapWidth<=0||options.mapHeight<=0)throw new Error(`Invalid island coast bounds for ${id}`);
  const samples=Math.max(36,Math.min(144,Math.round(options.samples??72)));
  const clearance=Math.max(0,options.clearance??8),margin=Math.max(0,options.margin??4),desired=Math.max(4,options.desiredRadius??44);
  let skippedOrigin=false,nearest=Infinity;for(const other of allCenters){if(!skippedOrigin&&other.x===center.x&&other.y===center.y){skippedOrigin=true;continue;}nearest=Math.min(nearest,Math.hypot(other.x-center.x,other.y-center.y));}
  const spacingRadius=Number.isFinite(nearest)?(nearest-clearance)/2:desired;
  const boundsRadius=Math.min(center.x-margin,options.mapWidth-center.x-margin,center.y-margin,options.mapHeight-center.y-margin);
  const identity=`${options.seed}:${id}`,variation=.84+scalar(`${identity}:size`)*.16,safeRadius=Math.min(desired*variation,spacingRadius,boundsRadius);if(!Number.isFinite(safeRadius)||safeRadius<=.01)throw new Error(`No spacing-safe island radius for ${id}`);
  const aspect=.64+scalar(`${identity}:aspect`)*.28,rotation=scalar(`${identity}:rotation`)*TAU;
  const bayAngle=scalar(`${identity}:bay-angle`)*TAU;
  const headlandAngle=bayAngle+Math.PI*(.58+scalar(`${identity}:headland-separation`)*.38);
  const secondBayAngle=bayAngle+Math.PI*(.62+scalar(`${identity}:second-bay-separation`)*.66);
  const secondHeadlandAngle=headlandAngle+Math.PI*(.52+scalar(`${identity}:second-headland-separation`)*.48);
  const periodicBump=(angle:number,at:number,concentration:number)=>Math.exp(concentration*(Math.cos(angle-at)-1));
  const harmonics=[
    {frequency:2,amplitude:.085+scalar(`${identity}:h2-amplitude`)*.045,phase:scalar(`${identity}:h2-phase`)*TAU},
    {frequency:3,amplitude:.055+scalar(`${identity}:h3-amplitude`)*.04,phase:scalar(`${identity}:h3-phase`)*TAU},
    {frequency:5,amplitude:.03+scalar(`${identity}:h5-amplitude`)*.03,phase:scalar(`${identity}:h5-phase`)*TAU},
    {frequency:7,amplitude:.016+scalar(`${identity}:h7-amplitude`)*.018,phase:scalar(`${identity}:h7-phase`)*TAU},
    {frequency:11,amplitude:.006+scalar(`${identity}:h11-amplitude`)*.009,phase:scalar(`${identity}:h11-phase`)*TAU},
  ];
  const raw=Array.from({length:samples},(_,index)=>{
    const angle=index*TAU/samples;
    const fourier=harmonics.reduce((sum,item)=>sum+item.amplitude*Math.cos(item.frequency*angle+item.phase),0);
    const broadHeadland=(.27+scalar(`${identity}:headland-depth`)*.11)*periodicBump(angle,headlandAngle,2.7);
    const secondaryHeadland=(.09+scalar(`${identity}:second-headland-depth`)*.07)*periodicBump(angle,secondHeadlandAngle,6);
    const broadBay=(.43+scalar(`${identity}:bay-depth`)*.12)*periodicBump(angle,bayAngle,4.2);
    const secondaryBay=(.1+scalar(`${identity}:second-bay-depth`)*.06)*periodicBump(angle,secondBayAngle,8);
    const radial=(1+fourier)*(1+broadHeadland+secondaryHeadland-broadBay-secondaryBay);
    const localX=Math.cos(angle)*radial,localY=Math.sin(angle)*radial*aspect;
    return{x:localX*Math.cos(rotation)-localY*Math.sin(rotation),y:localX*Math.sin(rotation)+localY*Math.cos(rotation)};
  });
  const rawRadius=Math.max(...raw.map(point=>Math.hypot(point.x,point.y))),scale=safeRadius/rawRadius;
  return raw.map(point=>({x:rounded(center.x+point.x*scale),y:rounded(center.y+point.y*scale)}));
}

/**
 * Adds bounded organic detail while building every undirected edge once.
 * A peer using the reverse edge receives the exact reversed chain, so shared
 * borders cannot drift, overlap, or open a gap.
 */
export function refineCaptureOutlines<T extends Outline>(outlines:readonly T[],options:CaptureRefinementOptions):Array<T&{points:CapturePoint[]}>{
  const target=Math.max(.001,options.targetSegmentLength??15),maximumOffset=Math.max(0,options.maximumOffset??3),chains=new Map<string,CapturePoint[]>();
  const chainFor=(left:CapturePoint,right:CapturePoint):CapturePoint[]=>{const key=edgeKey(left,right),known=chains.get(key);if(known)return pointKey(known[0]!)===pointKey(left)?known:[...known].reverse();
    const forward=pointKey(left)<pointKey(right),start=forward?left:right,end=forward?right:left,distance=Math.hypot(end.x-start.x,end.y-start.y);if(distance===0)return[{...left},{...right}];const steps=Math.max(2,Math.ceil(distance/target)),normalX=-(end.y-start.y)/distance,normalY=(end.x-start.x)/distance,amplitude=Math.min(maximumOffset,distance*.065),canonical:CapturePoint[]=[];
    for(let step=0;step<=steps;step+=1){const portion=step/steps;if(step===0)canonical.push({...start});else if(step===steps)canonical.push({...end});else{const noise=unit(`${options.seed}:${key}:${step}`),wave=Math.sin(Math.PI*portion),offset=amplitude*wave*(noise*.72+Math.sin(portion*Math.PI*3+unit(`${key}:phase`))*.28);canonical.push({x:Number((start.x+(end.x-start.x)*portion+normalX*offset).toFixed(4)),y:Number((start.y+(end.y-start.y)*portion+normalY*offset).toFixed(4))});}}
    chains.set(key,canonical);return forward?canonical:[...canonical].reverse();};
  return outlines.map(outline=>{const points:CapturePoint[]=[];for(let index=0;index<outline.points.length;index+=1){const chain=chainFor(outline.points[index]!,outline.points[(index+1)%outline.points.length]!);points.push(...chain.slice(0,-1));}return{...outline,points};});
}

export function captureSharedEdgeKey(left:CapturePoint,right:CapturePoint):string{return edgeKey(left,right);}
