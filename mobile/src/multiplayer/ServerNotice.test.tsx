import React from 'react';
import {View} from 'react-native';
import {act,fireEvent,render} from '@testing-library/react-native';
import {useServerNotices} from './ServerNotice';
function Harness({error,notice,scope='match-1'}:{error?:string|null;notice?:string|null;scope?:string}){const ui=useServerNotices(error,notice,scope);return <View>{ui.toast}{ui.historyButton}</View>;}
beforeEach(()=>jest.useFakeTimers());afterEach(()=>{jest.clearAllTimers();jest.useRealTimers();});
test('routine progress and authoritative refresh do not interrupt map',()=>{const view=render(<Harness notice="Move confirmed."/>);expect(view.queryByTestId('server-notice')).toBeNull();view.rerender(<Harness notice="The latest authoritative position was restored after missed updates."/>);expect(view.queryByTestId('server-notice')).toBeNull();});
test('necessary failure is brief, has details and stays available after expiry',()=>{const view=render(<Harness error="The request was not confirmed."/>);expect(view.getByTestId('server-notice')).toBeTruthy();act(()=>jest.advanceTimersByTime(5000));expect(view.queryByTestId('server-notice')).toBeNull();fireEvent.press(view.getByRole('button',{name:'Server notifications'}));expect(view.getByText('The request was not confirmed.')).toBeTruthy();});
test('repeated errors coalesce and dismiss/cleanup are safe',()=>{const view=render(<Harness error="Offline"/>);act(()=>jest.advanceTimersByTime(3000));view.rerender(<Harness/>);view.rerender(<Harness error="Offline"/>);act(()=>jest.advanceTimersByTime(2000));expect(view.queryByTestId('server-notice')).toBeNull();view.rerender(<Harness error="Different failure"/>);fireEvent.press(view.getByRole('button',{name:'Dismiss server notification'}));expect(view.queryByTestId('server-notice')).toBeNull();view.unmount();expect(jest.getTimerCount()).toBe(0);});
test('tap opens details; switching matches clears prior history',()=>{const view=render(<Harness notice="The server refused that request. The current match has been restored."/>);fireEvent.press(view.getByRole('button',{name:/Server notification:/}));expect(view.queryByTestId('server-notice')).toBeNull();expect(view.getByText(/The server refused/)).toBeTruthy();view.rerender(<Harness scope="match-2"/>);fireEvent.press(view.getByRole('button',{name:'Server notifications'}));expect(view.getByText('No recent server notifications.')).toBeTruthy();});

test('simultaneous failure details are retained once even behind a persistent error',()=>{
 const view=render(<Harness error="Connection failure" notice="Connection failure"/>);
 fireEvent.press(view.getByRole('button',{name:'Server notifications'}));expect(view.getAllByText('Connection failure')).toHaveLength(1);
 fireEvent.press(view.getByRole('button',{name:'Close'}));
 view.rerender(<Harness error="Connection failure" notice="Move rejected"/>);
 fireEvent.press(view.getByRole('button',{name:'Server notifications'}));expect(view.getByText('Connection failure')).toBeTruthy();expect(view.getByText('Move rejected')).toBeTruthy();
});
