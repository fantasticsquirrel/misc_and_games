import React from 'react';
import {render} from '@testing-library/react-native';
import {StyleSheet} from 'react-native';
import {Path} from 'react-native-svg';
import {CaptureArmyBadge} from './CaptureArmyBadge';
import {CAPTURE_MAP_STYLES} from './mapStyleTheme';
import {captureBadgeTextColor} from './armyBadgePresentation';
test.each(CAPTURE_MAP_STYLES)('%s badge fills with player color and has black border',mapStyle=>{
  const view=render(<CaptureArmyBadge territoryId="test" ownerLabel="P5" troops={33} color="#f9db6a" mapStyle={mapStyle}/>);
  const box=StyleSheet.flatten(view.getByTestId('capture-marker-test').props.style);
  if(mapStyle==='night-command'){
    const path=view.UNSAFE_getByType(Path);expect(path.props.fill).toBe('#f9db6a');expect(path.props.stroke).toBe('#000000');expect(path.props.strokeWidth).toBe(1);
  }else{expect(box.backgroundColor).toBe('#f9db6a');expect(box.borderColor).toBe('#000000');expect(box.borderWidth).toBe(1);}
  for(const part of ['owner','troops']){const node=view.getByTestId(`capture-${part}-test`),s=StyleSheet.flatten(node.props.style);expect(s.color).toBe(captureBadgeTextColor('#f9db6a'));expect(s.includeFontPadding).toBe(false);expect(node.props.allowFontScaling).toBe(false);expect(s.lineHeight).toBeGreaterThan(s.fontSize);}
  expect(box.overflow).toBe('visible');expect(box.height).toBeGreaterThanOrEqual(30);
});
test('huge counts expand, remain exact, and dark player text is white',()=>{
 const view=render(<CaptureArmyBadge territoryId="test" ownerLabel="P6" troops={Number.MAX_SAFE_INTEGER} color="#001122" mapStyle="coastal-atlas" size={34}/>);
 const box=StyleSheet.flatten(view.getByTestId('capture-marker-test').props.style);
 expect(box.width).toBeGreaterThan(100);expect(box.height).toBe(38);
 expect(view.getByTestId('capture-troops-test').props.children).toBe(Number.MAX_SAFE_INTEGER);
 expect(StyleSheet.flatten(view.getByTestId('capture-owner-test').props.style).color).toBe('#ffffff');
});
test.each(['N','?'])('neutral/unclaimed marker %s remains visible',ownerLabel=>{
 const view=render(<CaptureArmyBadge territoryId="test" ownerLabel={ownerLabel} troops={0} color="#68736c" mapStyle="classic"/>);
 expect(view.getByTestId('capture-owner-test').props.children).toBe(ownerLabel);expect(view.getByTestId('capture-troops-test').props.children).toBe(0);
});
test.each(CAPTURE_MAP_STYLES)('%s compact badge is 18 dp and hides only player row, never counts',mapStyle=>{
 const view=render(<CaptureArmyBadge territoryId="test" ownerLabel="P6" troops={99999} color="#001122" mapStyle={mapStyle} compact/>);
 const box=StyleSheet.flatten(view.getByTestId('capture-marker-test').props.style);
 expect(box.height).toBe(18);expect(box.width).toBeGreaterThan(48);expect(box.flexDirection).toBe('row');
 expect(view.queryByTestId('capture-owner-test')).toBeNull();
 const troops=view.getByTestId('capture-troops-test');expect(troops.props.children).toBe(99999);
 expect(StyleSheet.flatten(troops.props.style)).toMatchObject({fontSize:11,lineHeight:14,color:'#ffffff'});
 if(mapStyle==='night-command')expect(view.UNSAFE_getByType(Path).props).toMatchObject({fill:'#001122',stroke:'#000000',strokeWidth:1});
 else expect(box).toMatchObject({backgroundColor:'#001122',borderColor:'#000000',borderWidth:1});
});
test.each(['N','?'])('compact %s remains explicitly distinguishable on the same line',ownerLabel=>{
 const view=render(<CaptureArmyBadge territoryId="test" ownerLabel={ownerLabel} troops={0} color="#68736c" mapStyle="classic" compact/>);
 expect(view.getByTestId('capture-owner-test').props.children).toBe(ownerLabel);
 expect(view.getByTestId('capture-troops-test').props.children).toBe(0);
 expect(StyleSheet.flatten(view.getByTestId('capture-marker-test').props.style)).toMatchObject({height:18,flexDirection:'row'});
});
