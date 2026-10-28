import React from 'react';
import {fireEvent,render} from '@testing-library/react-native';
import {StyleSheet} from 'react-native';
import {CaptureDie,CaptureDiceSelector} from './CaptureDice';

test.each([1,2,3,4,5,6])('face %i has exactly its real pip count',face=>{
  const view=render(<CaptureDie face={face} attacker/>);
  expect(view.getAllByTestId('capture-die-pip')).toHaveLength(face);
  expect(StyleSheet.flatten(view.getByTestId(`capture-die-attacker-${face}`).props.style).backgroundColor).toBe('#ad282d');
});
test('defender is white and invalid face values are not invented',()=>{
  const view=render(<CaptureDie face={6}/>);
  expect(StyleSheet.flatten(view.getByTestId('capture-die-defender-6').props.style).backgroundColor).toBe('#fffaf0');
  view.rerender(<CaptureDie face={0}/>);expect(view.queryAllByTestId('capture-die-pip')).toHaveLength(0);
});
test.each([1,2,3])('count selector exposes only %i legal dice with accessible touch targets',max=>{
  const onChange=jest.fn(),view=render(<CaptureDiceSelector max={max} value={1} onChange={onChange}/>);
  const buttons=view.getAllByRole('radio');expect(buttons).toHaveLength(max);
  buttons.forEach((button,index)=>{
    expect(StyleSheet.flatten(button.props.style)).toMatchObject({minWidth:48,minHeight:48});
    fireEvent.press(button);expect(onChange).toHaveBeenLastCalledWith(index+1);
  });
  view.rerender(<CaptureDiceSelector max={max} value={max} onChange={onChange}/>);
  expect(view.getAllByTestId(/capture-die-attacker/)).toHaveLength(max);
  expect(view.getByTestId(`capture-dice-select-${max}`).props.accessibilityState.checked).toBe(true);
});
test('selector clamps stale counts visually and disables all interaction while pending',()=>{
  const onChange=jest.fn(),view=render(<CaptureDiceSelector max={2} value={3} onChange={onChange} disabled/>);
  expect(view.getAllByTestId(/capture-die-attacker/)).toHaveLength(2);
  expect(view.getByTestId('capture-dice-select-2').props.accessibilityState.checked).toBe(true);
  fireEvent.press(view.getByTestId('capture-dice-select-1'));expect(onChange).not.toHaveBeenCalled();
});
