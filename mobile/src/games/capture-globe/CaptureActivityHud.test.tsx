import React from 'react';
import {fireEvent,render} from '@testing-library/react-native';
import {CaptureBattleBanner,CaptureFollowButton} from './CaptureActivityHud';
import type {CaptureBattleResult} from './activity';

const battle:CaptureBattleResult={key:'a',rolls:3,attackerLosses:2,defenderLosses:4,latestActorId:'seat_2',latestFrom:'egypt',latestTo:'north-africa',capturedTerritoryIds:[]};
test('attack feedback explicitly labels aggregate losses, route and pending occupation without claiming a capture',()=>{
  const view=render(<CaptureBattleBanner battle={battle} mapId="earth-classic-v1" immersive pendingOccupation={{from:"egypt",to:"north-africa"}} turnActorId="seat_2"/>);
  const result=view.getByTestId('capture-battle-result');
  expect(result.props.accessibilityLabel).toContain('across 3 rolls');
  expect(result.props.accessibilityLabel).toContain('Attackers lost 2  ·  Defenders lost 4');
  expect(result.props.accessibilityLabel).toContain('Egypt → North Africa');
  expect(result.props.accessibilityLabel).toContain('Defences cleared — occupy to capture');
  expect(result.props.accessibilityLiveRegion).toBe('polite');
  expect(view.getByTestId('capture-battle-overlay').props.pointerEvents).toBe('box-none');
});
test('confirmed occupation stands out and capture-only feedback never invents loss totals',()=>{
  const view=render(<CaptureBattleBanner battle={{...battle,rolls:0,attackerLosses:0,defenderLosses:0,capturedTerritoryIds:['north-africa']}} mapId="earth-classic-v1"/>);
  expect(view.getByTestId('capture-battle-result').props.accessibilityLabel).toContain('CAPTURED: North Africa');
  expect(view.queryByText(/Attackers lost/)).toBeNull();
  view.rerender(<CaptureBattleBanner battle={null} mapId="earth-classic-v1"/>);
  expect(view.queryByTestId('capture-battle-result')).toBeNull();
});
test('Follow turn indicates enabled and manual-pause states and remains a deliberate toggle',()=>{
  const onPress=jest.fn(),view=render(<CaptureFollowButton enabled={false} status="off" onPress={onPress}/>);
  fireEvent.press(view.getByRole('button',{name:'Follow turn'}));expect(onPress).toHaveBeenCalledTimes(1);
  view.rerender(<CaptureFollowButton enabled status="following" onPress={onPress}/>);
  expect(view.getByRole('button',{name:'Following turn'}).props.accessibilityState.selected).toBe(true);
  view.rerender(<CaptureFollowButton enabled={false} status="paused" onPress={onPress}/>);
  expect(view.getByRole('button',{name:'Follow paused'}).props.accessibilityHint).toContain('manual camera movement');
});

test('popup shows actual red attacker and white defender faces labeled separately from aggregate totals',()=>{
  const view=render(<CaptureBattleBanner battle={{...battle,latestAttackerDice:[6,3,1],latestDefenderDice:[5,4]}} mapId="earth-classic-v1"/>);
  expect(view.getByTestId('capture-battle-result').props.accessibilityLabel).toContain('Latest roll: attacker dice 6, 3, 1; defender dice 5, 4');
  expect(view.getAllByTestId(/capture-die-attacker/)).toHaveLength(3);
  expect(view.getAllByTestId(/capture-die-defender/)).toHaveLength(2);
  expect(view.getByText('Latest roll')).toBeTruthy();
  view.rerender(<CaptureBattleBanner battle={battle} mapId="earth-classic-v1"/>);
  expect(view.queryByTestId('capture-latest-roll')).toBeNull();
  expect(view.getByTestId('capture-battle-result').props.accessibilityLabel).toContain('Attackers lost 2');
});

test('top-right dismissal has a 48dp accessible target isolated from map touches and keeps dice/history text unchanged',()=>{
  const dismiss=jest.fn(),stopPropagation=jest.fn();
  const view=render(<CaptureBattleBanner battle={battle} mapId="earth-classic-v1" onDismiss={dismiss}/>);
  const control=view.getByRole('button',{name:'Dismiss attack result'});
  expect(control.props.style).toMatchObject({position:'absolute',right:0,top:0,width:48,height:48});
  for(const event of ['touchStart','touchMove','touchEnd'])fireEvent(control,event,{stopPropagation});
  fireEvent.press(control,{stopPropagation});expect(stopPropagation).toHaveBeenCalledTimes(4);expect(dismiss).toHaveBeenCalledTimes(1);
  expect(control.props.onResponderTerminationRequest()).toBe(false);
  expect(view.getByTestId('capture-battle-result').props.pointerEvents).toBe('none');
  expect(view.getByTestId('capture-battle-result').props.accessibilityLabel).toContain('Attackers lost 2');
});

test('routine battle feedback is compact without losing accessible no-capture status',()=>{
 const view=render(<CaptureBattleBanner battle={{...battle,latestAttackerDice:[6,3,1],latestDefenderDice:[5,4]}} mapId="earth-classic-v1" onDismiss={jest.fn()}/>);
 expect(view.queryByText('No capture confirmed')).toBeNull();
 expect(view.getByTestId('capture-battle-result').props.accessibilityLabel).toContain('No capture confirmed');
 expect(view.getByText('Losses: Attackers 2 · Defenders 4')).toBeTruthy();
 const die=view.getByTestId('capture-die-attacker-6');
 expect(require('react-native').StyleSheet.flatten(die.props.style)).toMatchObject({width:22,height:22});
 let card=view.getByTestId('capture-battle-result').parent!;while(card.parent&&!require('react-native').StyleSheet.flatten(card.props.style)?.maxWidth)card=card.parent;
 expect(require('react-native').StyleSheet.flatten(card.props.style)).toMatchObject({maxWidth:400,paddingVertical:7});
});
