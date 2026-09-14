import React from 'react';
import { cleanup, fireEvent, render } from '@testing-library/react-native';
import { Modal, ScrollView, StyleSheet } from 'react-native';
import { GameModes } from './GameModes';
afterEach(cleanup);
const modes=[{id:'classic',label:'Classic',detail:'Original rules.'},{id:'arcade',label:'Arcade',detail:'Chain reactions.'}] as const;
test('selection is local until explicit new-game confirmation',()=>{
 const onStart=jest.fn(),onClose=jest.fn();const v=render(<GameModes title="Breakout modes" modes={modes} value="classic" onStart={onStart} onClose={onClose}/>);
 expect(v.getByRole('radio',{name:'Classic'}).props.accessibilityState.checked).toBe(true);
 fireEvent.press(v.getByRole('radio',{name:'Arcade'}));expect(onStart).not.toHaveBeenCalled();
 expect(v.getByRole('radio',{name:'Arcade'}).props.accessibilityState.checked).toBe(true);
 expect(v.getByText('Starting a new game resets this run.')).toBeTruthy();
 fireEvent.press(v.getByRole('button',{name:'Start new game'}));expect(onStart).toHaveBeenCalledWith('arcade');
});
test('cancel and native Back do not start or reset a game',()=>{
 const onStart=jest.fn(),onClose=jest.fn();const v=render(<GameModes title="Modes" modes={modes} value="classic" onStart={onStart} onClose={onClose}/>);
 fireEvent.press(v.getByRole('radio',{name:'Arcade'}));fireEvent.press(v.getByRole('button',{name:'Cancel'}));
 fireEvent(v.UNSAFE_getByType(Modal),'requestClose');expect(onClose).toHaveBeenCalledTimes(2);expect(onStart).not.toHaveBeenCalled();
});
test('dialog bounds scrolling content while both footer actions stay outside it',()=>{
 const v=render(<GameModes title="Modes" modes={modes} value="classic" onStart={()=>{}} onClose={()=>{}}/>);
 expect(StyleSheet.flatten(v.getByTestId('game-modes').props.style).maxHeight).toBe('100%');
 const scroll=v.UNSAFE_getByType(ScrollView);expect(scroll.findAllByProps({accessibilityLabel:'Cancel'})).toHaveLength(0);
 for(const label of ['Cancel','Start new game'])expect(v.getByRole('button',{name:label})).toBeEnabled();
});
