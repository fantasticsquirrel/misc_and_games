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
