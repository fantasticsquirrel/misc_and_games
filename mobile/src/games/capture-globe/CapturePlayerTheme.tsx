import React, { createContext, useContext } from 'react';

const CapturePlayerColor=createContext<string|undefined>(undefined);
/** Opt-in only: other hub games keep their existing button palette. */
export function CapturePlayerTheme({color,children}:{color?:string;children:React.ReactNode}) {
  return <CapturePlayerColor.Provider value={color}>{children}</CapturePlayerColor.Provider>;
}
export const useCapturePlayerColor=()=>useContext(CapturePlayerColor);
export function capturePlayerDarkColor(color:string):string {
  return '#'+[1,3,5].map(index=>Math.round(parseInt(color.slice(index,index+2),16)*.72).toString(16).padStart(2,'0')).join('');
}
