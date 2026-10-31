/** Player-local presentation only. Never serialized into game state. */
export type CaptureMapStyle = 'classic' | 'coastal-atlas' | 'night-command';
export const CAPTURE_MAP_STYLES: readonly CaptureMapStyle[] = ['classic','coastal-atlas','night-command'];
export function isCaptureMapStyle(value:unknown):value is CaptureMapStyle{return typeof value==='string'&&(CAPTURE_MAP_STYLES as readonly string[]).includes(value);}
export const CAPTURE_MAP_STYLE_THEMES = {
 classic:{water:'#102c2e',grid:'#6d8c8330',edge:'#fff1c8',regionEdge:'#f1d48a',route:'#e5c66f',selected:'#ffffff',label:'#fff6d9',labelBg:'#162723ed',labelBorder:'#c7b982',badge:'#fffdf0',badgeBg:'#162723',coastOuter:'#102c2e',coastInner:'#102c2e'},
 'coastal-atlas':{water:'#b8d0d2',grid:'#6b92921a',edge:'#435e5b',regionEdge:'#f8f3d6',route:'#486a73',selected:'#fff9c4',label:'#203e46',labelBg:'#f7f6e9f2',labelBorder:'#d5e1d4',badge:'#203e46',badgeBg:'#f7f6e9',coastOuter:'#94b3b8',coastInner:'#e4ecdf'},
 'night-command':{water:'#102330',grid:'#46687722',edge:'#c7dbd5',regionEdge:'#54717b',route:'#bd9b4d',selected:'#ffda72',label:'#e7f4ef',labelBg:'#193442f2',labelBorder:'#34525e',badge:'#e7f4ef',badgeBg:'#193442',coastOuter:'#223e4c',coastInner:'#365867'},
} as const;
function blend(base:string,overlay:string,amount:number):string{return '#'+[1,3,5].map(i=>Math.round(parseInt(base.slice(i,i+2),16)*(1-amount)+parseInt(overlay.slice(i,i+2),16)*amount).toString(16).padStart(2,'0')).join('');}
/** Muted land colors retain relative region/owner hues in either display mode. */
export function captureStyledLand(color:string,style:CaptureMapStyle):string{return style==='coastal-atlas'?blend(color,'#e6e6d4',.55):style==='night-command'?blend(color,'#183a46',.40):color;}
