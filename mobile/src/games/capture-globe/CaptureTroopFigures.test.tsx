import React from 'react';
import {Text as SvgText} from 'react-native-svg';
import {render} from '@testing-library/react-native';
import {configure} from '@testing-library/react-native';
beforeAll(()=>configure({defaultIncludeHiddenElements:true}));
afterAll(()=>configure({defaultIncludeHiddenElements:false}));
import {CaptureTroopFigures} from './CaptureTroopFigures';
test('shows each denomination without stealing map input or accessibility focus',()=>{
  const view=render(<CaptureTroopFigures troops={17} color="#ad282d"/>);
  expect(view.getAllByTestId('troop-figure-cannon')).toHaveLength(1);
  expect(view.getAllByTestId('troop-figure-cavalry')).toHaveLength(1);
  expect(view.getAllByTestId('troop-figure-soldier')).toHaveLength(2);
  const root=view.getByTestId('capture-troop-figures');expect(root.props.pointerEvents).toBe('none');expect(root.props.accessible).toBe(false);expect(root.props.importantForAccessibility).toBe('no-hide-descendants');
});
test('large armies get exact multiplication and changed counts update the figures',()=>{
  const view=render(<CaptureTroopFigures troops={127} color="#ad282d"/>);
  expect(view.getAllByTestId('troop-figure-cannon')).toHaveLength(1);expect(view.UNSAFE_getByType(SvgText).props.children).toBe('×12');
  view.rerender(<CaptureTroopFigures troops={5} color="#123456"/>);expect(view.queryByTestId('troop-figure-cannon')).toBeNull();expect(view.getAllByTestId('troop-figure-cavalry')).toHaveLength(1);
  view.rerender(<CaptureTroopFigures troops={0} color="#123456"/>);expect(view.queryByTestId('capture-troop-figures')).toBeNull();
});
