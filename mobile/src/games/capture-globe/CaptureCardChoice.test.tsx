import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import { CaptureCardChoice } from './CaptureCardChoice';

test('renders distinct original geometric art for every card symbol without changing its accessible choice name',()=>{
  const onPress=jest.fn(),symbols=['chevron','diamond','circle','wild'] as const;
  const view=render(<>{symbols.map(symbol=><CaptureCardChoice key={symbol} symbol={symbol} name={symbol==='wild'?'Wild':`${symbol} territory`} selected={symbol==='diamond'} onPress={onPress}/>)}</>);
  for(const symbol of symbols){
    expect(view.getByTestId(`capture-card-art-${symbol}`)).toBeTruthy();
    const choice=view.getByRole('radio',{name:`${symbol} · ${symbol==='wild'?'Wild':`${symbol} territory`}`});
    expect(choice.props.accessibilityState).toEqual({checked:symbol==='diamond'});
  }
  fireEvent.press(view.getByRole('radio',{name:'circle · circle territory'}));expect(onPress).toHaveBeenCalledTimes(1);
});

test('compact choice preserves geometric art, full name and selection while removing decorative metadata',()=>{
 const onPress=jest.fn();const view=render(<CaptureCardChoice symbol="diamond" name="Northwest Territory" selected compact onPress={onPress}/>);
 expect(view.getByTestId('capture-card-art-diamond')).toBeTruthy();
 const choice=view.getByRole('radio',{name:'diamond · Northwest Territory'});
 expect(choice.props.accessibilityState).toEqual({checked:true});
 expect(view.queryByText(/ATLAS COMMAND/)).toBeNull();
 expect(view.getByText('Northwest Territory')).toBeTruthy();
 fireEvent.press(choice);expect(onPress).toHaveBeenCalledTimes(1);
});
