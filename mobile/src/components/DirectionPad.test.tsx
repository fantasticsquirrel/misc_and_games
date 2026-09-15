import React from 'react';
import { fireEvent,render } from '@testing-library/react-native';
import {StyleSheet,View} from 'react-native';
import {DirectionPad,GameStage,Stats} from './ui';
const rect=(view:ReturnType<typeof render>,direction:string)=>StyleSheet.flatten(view.getByRole('button',{name:`Move ${direction}`}).props.style);
test('four arrows form a cross with full-size targets and original callbacks',()=>{
 const move=jest.fn();const view=render(<DirectionPad onMove={move}/>);
 const u=rect(view,'up'),l=rect(view,'left'),r=rect(view,'right'),d=rect(view,'down');
 expect(u.left).toBe(d.left);expect(l.top).toBe(r.top);expect(u.top).toBeLessThan(l.top);expect(d.top).toBeGreaterThan(l.top);expect(l.left).toBeLessThan(u.left);expect(r.left).toBeGreaterThan(u.left);
 for(const direction of ['up','left','right','down']){const style=rect(view,direction);expect(style.width).toBeGreaterThanOrEqual(48);expect(style.height).toBeGreaterThanOrEqual(48);fireEvent.press(view.getByRole('button',{name:`Move ${direction}`}));}
 expect(move.mock.calls.map(c=>c[0])).toEqual(['up','left','right','down']);
});
test('horizontal-only pad uses opposite arms without fake up/down controls',()=>{
 const move=jest.fn();const view=render(<DirectionPad onMove={move} horizontalOnly/>);
 expect(view.queryByRole('button',{name:'Move up'})).toBeNull();expect(view.queryByRole('button',{name:'Move down'})).toBeNull();const l=rect(view,'left'),r=rect(view,'right');expect(l.top).toBe(r.top);expect(r.left-l.left).toBeGreaterThan(l.width);
});
test('all pad arms honor disabled state',()=>{const move=jest.fn();const view=render(<DirectionPad onMove={move} disabled/>);for(const d of ['up','left','right','down']){const b=view.getByRole('button',{name:`Move ${d}`});expect(b).toBeDisabled();fireEvent.press(b);}expect(move).not.toHaveBeenCalled();});
test('short landscape allocates a separate navigation column without shrinking targets',()=>{
 const view=render(<GameStage title="Snake" stats={compact=><Stats compact={compact} score={1} best={2}/>} navigation={<DirectionPad onMove={()=>{}}/>} board={size=><View testID="board" style={{width:size,height:size}}/>}><View style={{height:48}}/></GameStage>);
 fireEvent(view.getByTestId('game-stage'),'layout',{nativeEvent:{layout:{width:616,height:188,x:0,y:0}}});
 expect(StyleSheet.flatten(view.getByTestId('game-controls').props.style).flexDirection).toBe('row');expect(view.getByRole('button',{name:'Move up'})).toBeTruthy();expect(StyleSheet.flatten(view.getByTestId('board').props.style).height).toBeLessThanOrEqual(188);
});
