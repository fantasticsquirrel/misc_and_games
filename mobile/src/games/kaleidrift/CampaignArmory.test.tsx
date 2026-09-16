import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import { Modal } from 'react-native';
import CampaignArmory from './CampaignArmory';
import { createCampaignProgress } from './campaign';

function setup() {
  const onReset=jest.fn(), onClose=jest.fn();
  const props={visible:true,progress:{...createCampaignProgress(),credits:400,highestUnlocked:20},onReset,onClose,onPurchase:jest.fn(),onShow:jest.fn(),onDismiss:jest.fn(),headingRef:React.createRef<any>()};
  const view=render(<CampaignArmory {...props}/>);
  return {view,onReset,onClose,props};
}
test('Campaign reset requires two distinct confirmations and explains Campaign-only loss', () => {
  const {view,onReset}=setup();
  fireEvent.press(view.getByRole('button',{name:'Reset campaign progress'}));
  expect(view.getByText(/Arcade scores, settings and other games are kept/)).toBeTruthy();
  expect(onReset).not.toHaveBeenCalled();
  fireEvent.press(view.getByRole('button',{name:'Continue to final confirmation'}));
  expect(onReset).not.toHaveBeenCalled();
  fireEvent.press(view.getByRole('button',{name:'Erase campaign and start at level 1'}));
  expect(onReset).toHaveBeenCalledTimes(1);
  expect(view.queryByRole('button',{name:'Erase campaign and start at level 1'})).toBeNull();
});
test.each([1,2])('Cancel at confirmation %i never resets', stage => {
  const {view,onReset}=setup();
  fireEvent.press(view.getByRole('button',{name:'Reset campaign progress'}));
  if(stage===2) fireEvent.press(view.getByRole('button',{name:'Continue to final confirmation'}));
  fireEvent.press(view.getByRole('button',{name:'Cancel reset'}));
  expect(onReset).not.toHaveBeenCalled();
  expect(view.getByRole('header',{name:'Campaign armory'})).toBeTruthy();
});
test('Android Back cancels reset instead of confirming, reopening has no stale final confirmation', () => {
  const {view,onReset,onClose,props}=setup();
  fireEvent.press(view.getByRole('button',{name:'Reset campaign progress'}));
  fireEvent.press(view.getByRole('button',{name:'Continue to final confirmation'}));
  fireEvent(view.UNSAFE_getByType(Modal),'requestClose');
  expect(onReset).not.toHaveBeenCalled(); expect(onClose).not.toHaveBeenCalled();
  expect(view.getByRole('header',{name:'Campaign armory'})).toBeTruthy();
  fireEvent.press(view.getByRole('button',{name:'Reset campaign progress'}));
  fireEvent.press(view.getByRole('button',{name:'Continue to final confirmation'}));
  view.rerender(<CampaignArmory {...props} visible={false}/>);
  view.rerender(<CampaignArmory {...props}/>);
  expect(view.queryByRole('button',{name:'Erase campaign and start at level 1'})).toBeNull();
});
