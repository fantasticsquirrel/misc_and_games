import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import { BoardMatchSetup, DEFAULT_MATCH } from './BoardMatchSetup';
import { BoardGameLayout } from './BoardGameLayout';

function setup() {
  const start=jest.fn(), cancel=jest.fn();
  const view=render(<BoardMatchSetup options={DEFAULT_MATCH} sides={['White','Black']} onStart={start} onCancel={cancel}/>);
  const press=(name:string)=>fireEvent.press(view.getByRole('radio',{name}));
  return {view,start,cancel,press};
}
test('setup starts in pass-and-play and exposes exactly five numbered AI levels only when selected',()=>{
  const {view,press}=setup();
  expect(view.getByRole('radio',{name:'Two players'}).props.accessibilityState.checked).toBe(true);
  expect(view.queryByRole('radio',{name:'3 · Medium'})).toBeNull();
  press('Play computer');
  const levels=view.getAllByRole('radio').filter(r=>/^\d ·/.test(r.props.accessibilityLabel));
  expect(levels.map(r=>r.props.accessibilityLabel)).toEqual(['1 · Beginner','2 · Easy','3 · Medium','4 · Hard','5 · Expert']);
  expect(view.getByRole('radio',{name:'3 · Medium'}).props.accessibilityState.checked).toBe(true);
});
test('draft opponent, difficulty and human side apply only on explicit start',()=>{
  const {view,press,start}=setup(); press('Play computer'); press('5 · Expert'); press('Play Black');
  expect(start).not.toHaveBeenCalled();
  expect(view.getByRole('radio',{name:'5 · Expert'}).props.accessibilityState.checked).toBe(true);
  fireEvent.press(view.getByRole('button',{name:'Start new game'}));
  expect(start).toHaveBeenCalledWith({opponent:'computer',level:5,humanFirst:false});
  expect(DEFAULT_MATCH).toEqual({opponent:'human',level:3,humanFirst:true});
});
test('cancel never applies drafts and switching back retains pass-and-play',()=>{
  const {view,press,start,cancel}=setup(); press('Play computer'); press('2 · Easy'); press('Two players');
  expect(view.queryByRole('radio',{name:'Play White'})).toBeNull();
  fireEvent.press(view.getByRole('button',{name:'Cancel'}));
  expect(cancel).toHaveBeenCalledTimes(1); expect(start).not.toHaveBeenCalled();
});
test('paused computer replaces Undo with a visible resume action without another toolbar row',()=>{
  const resume=jest.fn();
  const view=render(<BoardGameLayout title="Chess" status="Computer paused" board={()=>null} canUndo={false}
    onUndo={jest.fn()} onFlip={jest.fn()} onNew={jest.fn()} onHelp={jest.fn()} onResume={resume}/>);
  expect(view.queryByRole('button',{name:'Undo'})).toBeNull();
  expect(view.getAllByRole('button')).toHaveLength(4);
  fireEvent.press(view.getByRole('button',{name:'Resume computer'})); expect(resume).toHaveBeenCalledTimes(1);
});
