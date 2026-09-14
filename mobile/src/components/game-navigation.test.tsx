import React from 'react';
import {act,cleanup,render} from '@testing-library/react-native';
import {AccessibilityInfo,AppState} from 'react-native';
import Game2048 from '../games/2048/Screen';
import Snake from '../games/snake/Screen';
import Breakout from '../games/breakout/Screen';
import {GameStage,DirectionPad} from './ui';
import {createStore,emptyData} from '../storage/store';
beforeEach(()=>{AppState.currentState='active';jest.spyOn(AccessibilityInfo,'isReduceMotionEnabled').mockResolvedValue(true);});
afterEach(()=>{cleanup();jest.restoreAllMocks();});
test.each([['2048',Game2048,false],['Snake',Snake,false],['Breakout',Breakout,true]] as const)('%s uses the shared spatial pad in measured navigation allocation',async(_name,Screen,horizontalOnly)=>{
 const store=createStore({getItem:async()=>null,setItem:async()=>{}});await store.hydrate();const view=render(<Screen store={store} data={emptyData()}/>);await act(async()=>{});
 expect(view.UNSAFE_getByType(GameStage).props.navigation).toBeTruthy();expect(!!view.UNSAFE_getByType(DirectionPad).props.horizontalOnly).toBe(horizontalOnly);
 expect(view.getAllByRole('button',{name:/^Move /})).toHaveLength(horizontalOnly?2:4);
});
