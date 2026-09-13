import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import { StyleSheet, View } from 'react-native';
import { GameStage } from './ui';

test.each([[760, 1050, 250], [1120, 650, 260], [296, 550, 270], [976, 500, 300]])('stage fits measured %sx%s with %s-high controls', (width, height, controlsHeight) => {
  const view = render(<GameStage board={size => <View testID="measured-board" style={{width:size,height:size}}/>}><View/></GameStage>);
  fireEvent(view.getByTestId('game-stage'), 'layout', {nativeEvent:{layout:{width,height,x:0,y:0}}});
  fireEvent(view.getByTestId('game-controls'), 'layout', {nativeEvent:{layout:{width:260,height:controlsHeight,x:0,y:0}}});
  const stage = StyleSheet.flatten(view.getByTestId('game-stage').props.style);
  const board = StyleSheet.flatten(view.getByTestId('measured-board').props.style);
  expect(board.width).toBeGreaterThan(0);
  expect(board.width).toBe(board.height);
  expect(board.width).toBeLessThanOrEqual(width);
  if (stage.flexDirection === 'column') expect(board.height + controlsHeight + Number(stage.gap)).toBeLessThanOrEqual(height);
  else expect(board.height).toBeLessThanOrEqual(height);
});
