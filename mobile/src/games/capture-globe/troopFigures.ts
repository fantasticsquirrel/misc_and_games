/** Original vector artwork. No flags or allegiance-specific insignia. */
export type TroopFigureKind = 'soldier' | 'cavalry' | 'cannon';
export interface TroopFigure {readonly kind:TroopFigureKind;readonly value:1|5|10;readonly quantity:number}
export interface TroopFigurePart {readonly path:string;readonly paint:'owner'|'ink'|'cream';readonly stroke?:boolean}
export const TROOP_FIGURE_VIEWBOX = 40;
export const MAX_TROOP_FIGURES = 6;
/** Owner-colored coats, kepis, carbines, a mounted horse, and a spoked field gun. */
export const TROOP_FIGURE_PARTS:Readonly<Record<TroopFigureKind,readonly TroopFigurePart[]>>={
  soldier:[
    {path:'M28 3L30 3L30 31L28 31Z M26 23L31 23L31 27L26 27Z',paint:'ink'},
    {path:'M14 11L21 11L23 17L26 22L29 18L31 20L27 26L22 24L22 27L12 27L12 19L9 25L6 23L11 13Z',paint:'owner',stroke:true},
    {path:'M12 27L17 27L17 35L19 37L10 37L10 35L12 34Z M18 27L22 27L25 35L28 36L28 38L21 38L18 32Z',paint:'ink'},
    {path:'M14 6L22 6L22 11L19 14L15 11Z',paint:'cream',stroke:true},
    {path:'M12 4L22 3L23 7L26 8L13 9Z',paint:'owner',stroke:true},
    {path:'M13 23L22 23L22 25L13 25Z M17 16L19 16L19 18L17 18Z M17 20L19 20L19 22L17 22Z',paint:'cream'},
  ],
  cavalry:[
    {path:'M8 21L5 18L2 20L1 27L4 25L5 23L7 25Z',paint:'ink'},
    {path:'M7 21Q15 17 23 21L27 16L29 10L32 13L35 12L38 17L36 21L31 19L29 25L29 29L33 35L30 37L25 29L22 28L18 28L16 35L12 37L10 35L13 32L12 27L9 27L8 34L4 37L2 35L5 32Z',paint:'owner',stroke:true},
    {path:'M14 18L23 18L24 23L14 23Z M30 13L33 13L32 17L30 19Z',paint:'cream',stroke:true},
    {path:'M17 10L22 10L23 14L28 16L27 18L21 17L21 21L24 27L21 29L17 22Z',paint:'owner',stroke:true},
    {path:'M17 5L22 5L22 10L20 12L17 9Z',paint:'cream',stroke:true},
    {path:'M15 3L22 2L23 5L26 6L16 7Z M14 9L16 8L13 20L11 20Z',paint:'ink'},
    {path:'M22 15L30 18L31 22',paint:'ink',stroke:true},
  ],
  cannon:[
    {path:'M15 24L37 34L37 37L12 29Z',paint:'owner',stroke:true},
    {path:'M6 17L32 9L35 10L36 15L33 17L9 23L6 22Z',paint:'ink',stroke:true},
    {path:'M29 10L32 9L34 16L31 17Z M7 18L10 17L12 22L9 23Z',paint:'cream'},
    {path:'M11 23L25 19L27 26L14 30Z',paint:'owner',stroke:true},
    {path:'M20 29A9 9 0 1 1 2 29A9 9 0 1 1 20 29Z',paint:'cream',stroke:true},
    {path:'M18 29A7 7 0 1 1 4 29A7 7 0 1 1 18 29Z',paint:'owner',stroke:true},
    {path:'M11 22L11 36M4 29L18 29M6 24L16 34M6 34L16 24',paint:'ink',stroke:true},
    {path:'M13 29A2 2 0 1 1 9 29A2 2 0 1 1 13 29Z',paint:'cream',stroke:true},
  ],
};

/** Exact, constant-space change-making: never generate one node for every troop. */
export function decomposeTroopFigures(troops:number):readonly TroopFigure[]{
  if(!Number.isSafeInteger(troops)||troops<1)return [];
  const cannons=Math.floor(troops/10),cavalry=Math.floor((troops%10)/5),soldiers=troops%5;
  const result:TroopFigure[]=[];
  if(cannons>0){
    if(cannons+cavalry+soldiers<=MAX_TROOP_FIGURES){
      for(let index=0;index<cannons;index++)result.push({kind:'cannon',value:10,quantity:1});
    }else result.push({kind:'cannon',value:10,quantity:cannons});
  }
  if(cavalry)result.push({kind:'cavalry',value:5,quantity:1});
  for(let index=0;index<soldiers;index++)result.push({kind:'soldier',value:1,quantity:1});
  return result;
}

export interface TroopDisplayLayout {
  readonly width:number;readonly height:number;readonly size:number;
  readonly figures:readonly (TroopFigure&{readonly x:number;readonly y:number;readonly badge:string|null})[];
}
/** Screen-space bounds; caller compensates camera scale. At most 3 columns × 2 rows. */
export function troopDisplayLayout(troops:number,size=24):TroopDisplayLayout{
  const safeSize=Number.isFinite(size)?Math.max(.1,Math.min(40,size)):24;
  const figures=decomposeTroopFigures(troops),columns=Math.min(3,figures.length),rows=Math.ceil(figures.length/3);
  const gap=safeSize*.15,cellWidth=safeSize+gap,rowHeight=safeSize+safeSize*.34;
  const width=columns?columns*cellWidth-gap:0,height=rows?(rows-1)*rowHeight+safeSize*1.27:0;
  return {width,height,size:safeSize,figures:figures.map((figure,index)=>{
    const row=Math.floor(index/3),rowCount=Math.min(3,figures.length-row*3);
    return {...figure,x:(width-(rowCount*cellWidth-gap))/2+(index%3)*cellWidth,y:row*rowHeight,badge:figure.quantity>1?`×${figure.quantity}`:null};
  })};
}

/** Alias for callers that name their map-overlay geometry by feature. */
export const captureTroopFigureLayout=troopDisplayLayout;
