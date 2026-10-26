import React from 'react';
import {render} from '@testing-library/react-native';
import {StyleSheet} from 'react-native';
import {Button,colors} from '../../components/ui';
import {CaptureOverlayButton} from './CaptureOverlayButton';
import {CapturePlayerTheme,capturePlayerDarkColor} from './CapturePlayerTheme';
import {CAPTURE_SEAT_COLORS} from './actionGuidance';

test('Capture opt-in themes primary, secondary and overlay buttons without changing other games',()=>{
 const view=render(<><Button label="Other game" onPress={()=>{}}/><CapturePlayerTheme color={CAPTURE_SEAT_COLORS[0]}><Button label="Move" onPress={()=>{}}/><Button label="Cards" secondary onPress={()=>{}}/><CaptureOverlayButton label="Map controls" onPress={()=>{}}/></CapturePlayerTheme></>);
 const style=(label:string)=>StyleSheet.flatten(view.getByRole('button',{name:label}).props.style);
 expect(style('Other game').backgroundColor).toBe(colors.teal);
 expect(style('Move')).toMatchObject({backgroundColor:capturePlayerDarkColor(CAPTURE_SEAT_COLORS[0]),borderColor:CAPTURE_SEAT_COLORS[0]});
 expect(style('Cards').borderColor).toBe(CAPTURE_SEAT_COLORS[0]);
 expect(style('Map controls').backgroundColor).toBe(capturePlayerDarkColor(CAPTURE_SEAT_COLORS[0])+'d9');
});

test('every player overlay maintains 4.5:1 text contrast even over white map content',()=>{
 const luminance=(rgb:number[])=>rgb.map(value=>{const s=value/255;return s<=.04045?s/12.92:((s+.055)/1.055)**2.4;}).reduce((sum,value,index)=>sum+value*[.2126,.7152,.0722][index]!,0);
 const foreground=luminance([255,248,231]);
 for(const color of CAPTURE_SEAT_COLORS){const dark=capturePlayerDarkColor(color),alpha=217/255,background=luminance([1,3,5].map(index=>parseInt(dark.slice(index,index+2),16)*alpha+255*(1-alpha)));expect((foreground+.05)/(background+.05)).toBeGreaterThanOrEqual(4.5);}
});
