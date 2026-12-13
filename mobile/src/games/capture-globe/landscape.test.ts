import React from 'react';
import {render} from '@testing-library/react-native';
import {CaptureOverlayButton} from './CaptureOverlayButton';
import {captureActionPlacement,captureUsesOverlayLayout,captureLandscapeStyles} from './landscape';
import {StyleSheet} from 'react-native';

test.each([[320,640],[390,844],[459,1024],[599,1000],[640,272],[1024,768]])('map-first overlays protect phone/landscape space at %ix%i',(width,height)=>{
  expect(captureUsesOverlayLayout(width,height)).toBe(true);
});
test.each([[600,960],[800,1280]])('portrait tablet %ix%i retains inline layout',(width,height)=>{
  expect(captureUsesOverlayLayout(width,height)).toBe(false);
});
test('narrow HUD and right controls reserve distinct columns',()=>{
  expect(StyleSheet.flatten(captureLandscapeStyles.narrowHud).maxWidth).toBe('44%');
  expect(StyleSheet.flatten(captureLandscapeStyles.narrowMenu).maxWidth).toBe('48%');
  expect(StyleSheet.flatten(captureLandscapeStyles.narrowActions).maxWidth).toBe('48%');
  // At the minimum supported 320dp viewport, outer8dp margins still leave
  // positive separation between 44%-wide left and 48%-wide right controls.
  expect(320*(1-.44-.48)-16).toBeGreaterThan(0);
});

test('long LAN overlay labels wrap within their column without shrinking touch targets',()=>{
  const label='Commander selected · Move with troops';
  const view=render(React.createElement(CaptureOverlayButton,{label,onPress:()=>{}}));
  expect(StyleSheet.flatten(view.getByRole('button',{name:label}).props.style)).toMatchObject({minWidth:48,minHeight:48});
  expect(StyleSheet.flatten(view.getByText(label).props.style)).toMatchObject({maxWidth:'100%',flexShrink:1,textAlign:'center'});
  expect(view.getByText(label).props.numberOfLines).toBeUndefined();
});

test('the same measured width can favor different placements based on available map height and aspect',()=>{
 const earth={width:1000,height:620};
 expect(typeof captureActionPlacement).toBe('function');
 expect(captureActionPlacement({width:776,height:1196},earth)).toBe('below');
 expect(captureActionPlacement({width:776,height:480},earth)).toBe('beside');
 expect(captureActionPlacement({width:776,height:480},{width:1000,height:120})).toBe('below');
});
