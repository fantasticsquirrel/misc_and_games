import React from 'react';
import { render, cleanup } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import type { Shot } from './engine';

import { ShotVisual } from './ShotVisual';
const pulse:Shot={id:1,x:100,y:120,vx:630,vy:0,radius:4.5,kind:'pulse',weapon:'pulse'};
afterEach(cleanup);
test.each(['full','reduced'] as const)('Rapid remains a cyan narrow bolt, not the cream Pulse circle, with %s effects',effects=>{
 const view=render(<><ShotVisual shot={pulse} scale={0.5} effects={effects}/><ShotVisual shot={{...pulse,id:2,weapon:'rapid',angle:Math.PI/2}} scale={0.5} effects={effects}/></>);
 const p=StyleSheet.flatten(view.getByTestId('polygon-panic-shot-1').props.style);
 const r=StyleSheet.flatten(view.getByTestId('polygon-panic-shot-2').props.style);
 expect(p.backgroundColor).toBe('#f9f4c4');expect(p.width).toBe(p.height);
 expect(r.backgroundColor).toBe('#62e8ff');expect(r.width).toBeGreaterThan(r.height*2);
 expect(r.borderRadius).toBeLessThan(p.borderRadius);
 expect(r.left+r.width/2).toBeCloseTo(50);expect(r.top+r.height/2).toBeCloseTo(60);
 expect(r.transform).toEqual([{rotate:'90deg'}]);
 expect(view.queryByTestId('polygon-panic-shot-tail-2')!==null).toBe(effects==='full');
});
test('legacy Pulse, rockets and lasers retain their appearance and test identifiers',()=>{
 const view=render(<><ShotVisual shot={{...pulse,weapon:undefined}} scale={1} effects="full"/><ShotVisual shot={{...pulse,id:2,kind:'rocket',radius:7.65}} scale={1} effects="full"/><ShotVisual shot={{...pulse,id:3,kind:'laser',laserLength:150}} scale={1} effects="reduced"/></>);
 expect(view.getByTestId('polygon-panic-shot-1')).toHaveStyle({width:9,height:9,backgroundColor:'#f9f4c4'});
 expect(view.getByTestId('polygon-panic-shot-2')).toHaveStyle({width:15.3,height:15.3,backgroundColor:'#ffb36d'});
 expect(view.getByTestId('polygon-panic-shot-3')).toHaveStyle({width:150,height:4});
 expect(view.queryByTestId('polygon-panic-shot-tail-3')).toBeNull();
});
