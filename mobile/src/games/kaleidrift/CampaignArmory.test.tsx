import React from 'react';
import { fireEvent, render, within } from '@testing-library/react-native';
import { Modal, ScrollView, StyleSheet, useWindowDimensions } from 'react-native';
import CampaignArmory from './CampaignArmory';
import { CAMPAIGN_TECH_TREE, createCampaignProgress, purchaseTech, type CampaignProgress } from './campaign';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: jest.fn(() => ({ width: 390, height: 844, scale: 1, fontScale: 1 })),
}));

beforeEach(() => {
  jest.mocked(useWindowDimensions).mockReturnValue({ width: 390, height: 844, scale: 1, fontScale: 1 });
});

function setup(progress: CampaignProgress = { ...createCampaignProgress(), credits: 400, highestUnlocked: 20 }) {
  const onReset = jest.fn(), onClose = jest.fn();
  const props = { visible: true, progress, onReset, onClose, onPurchase: jest.fn(), onShow: jest.fn(), onDismiss: jest.fn(), headingRef: React.createRef<any>() };
  const view = render(<CampaignArmory {...props}/>);
  return { view, onReset, onClose, props };
}
function openReset(view: ReturnType<typeof render>) {
  fireEvent.press(view.getByRole('button', { name: 'Campaign options' }));
  fireEvent.press(view.getByRole('button', { name: 'Reset campaign progress' }));
}

test.each([
  ['default upgrades', [], false],
  ['weapon details', ['Weapon details +'], false],
  ['locked weapon', ['Trident'], false],
  ['locked weapon details', ['Trident', 'Weapon details +'], false],
  ['defense unlock', ['Defense'], false],
  ['defense details', ['Defense', 'Defense details +'], false],
  ['defense upgrades', ['Defense'], true],
  ['options', ['Options'], false],
  ['first reset confirmation', ['Options', 'Reset campaign progress'], false],
  ['final reset confirmation', ['Options', 'Reset campaign progress', 'Continue to final confirmation'], false],
] as const)('spoken button labels contain visible text in %s', (_state, steps, shieldOwned) => {
  const progress = { ...createCampaignProgress(), credits: 400 };
  const { view } = setup(shieldOwned ? purchaseTech(progress, 'shield-core') : progress);
  for (const text of steps) fireEvent.press(view.getByText(text));
  const mismatches: { visible: string; spoken: string }[] = [];
  for (const button of view.getAllByRole('button')) {
    for (const text of within(button).getAllByText(/\S/)) {
      // Selector chevrons are decorative; selected/expanded state is spoken separately.
      if (text.props.accessibilityElementsHidden || text.props.importantForAccessibility === 'no') continue;
      const visible = [text.props.children].flat().join('');
      const spoken = button.props.accessibilityLabel as string;
      if (!spoken.toLowerCase().includes(visible.toLowerCase())) mismatches.push({ visible, spoken });
    }
  }
  expect(mismatches).toEqual([]);
});

test('fixed header keeps credits and Done outside every scroll surface and preserves modal lifecycle', () => {
  const { view, props, onClose } = setup();
  const header = within(view.getByTestId('armory-header'));
  expect(header.getByText('Credits: 400')).toBeTruthy();
  expect(header.getByText('Done')).toBeTruthy();
  for (const scroll of view.UNSAFE_getAllByType(ScrollView)) {
    expect(within(scroll).queryByText('Credits: 400')).toBeNull();
    expect(within(scroll).queryByRole('button', { name: 'Done — close campaign armory' })).toBeNull();
  }
  fireEvent(view.UNSAFE_getByType(Modal), 'show');
  fireEvent(view.UNSAFE_getByType(Modal), 'dismiss');
  expect(props.onShow).toHaveBeenCalledTimes(1);
  expect(props.onDismiss).toHaveBeenCalledTimes(1);
  fireEvent.press(header.getByRole('button', { name: 'Done — close campaign armory' }));
  expect(onClose).toHaveBeenCalledTimes(1);
});

test('phone groups each family in a compact accordion with only one set of upgrade controls', () => {
  const { view, props } = setup();
  expect(view.getByText('All unlocked weapons fire together.')).toBeTruthy();
  expect(view.getByText('Projectiles: 1 → 2')).toBeTruthy();
  expect(view.getByText('Fire rate: 8.3 → 8.9 volleys/s')).toBeTruthy();
  expect(view.queryByText(/Ten ranks shorten/)).toBeNull();
  fireEvent.press(view.getByRole('button', { name: 'Upgrade · 40 credits — Pulse projectile count' }));
  expect(props.onPurchase).toHaveBeenCalledWith('pulse-count');
  fireEvent.press(view.getByRole('button', { name: /^Select Trident —/ }));
  expect(view.queryByRole('button', { name: /Upgrade · .* — Pulse/ })).toBeNull();
  expect(view.queryByRole('button', { name: /Upgrade · .* — Trident (projectile count|fire rate)/ })).toBeNull();
  expect(view.getByText('Unlock Trident to upgrade count and fire rate.')).toBeTruthy();
  fireEvent.press(view.getByRole('button', { name: 'Unlock · 30 credits — Trident unlock' }));
  expect(props.onPurchase).toHaveBeenCalledWith('trident-unlock');
  view.rerender(<CampaignArmory {...props} progress={purchaseTech(props.progress, 'trident-unlock')}/>);
  expect(view.queryByRole('button', { name: 'Unlock · 30 credits — Trident unlock' })).toBeNull();
  expect(view.getByText('Projectiles: 3 → 4')).toBeTruthy();
  expect(view.getByRole('button', { name: 'Upgrade · 33 credits — Trident fire rate' })).toBeTruthy();
  fireEvent.press(view.getByRole('button', { name: /^Select Trident —/ }));
  expect(view.queryByText('Projectiles: 3 → 4')).toBeNull();
});

test('owned weapons precede locked families without hiding discoverable weapons', () => {
  const progress = purchaseTech({ ...createCampaignProgress(), credits: 1000 }, 'scatter-unlock');
  const { view } = setup(progress);
  const selectors = view.getAllByRole('button').filter(button => /^Select /.test(button.props.accessibilityLabel));
  expect(selectors.map(button => button.props.accessibilityLabel.split(' — ')[0])).toEqual([
    'Select Pulse', 'Select Scatter', 'Select Trident', 'Select Rapid', 'Select Seeker', 'Select Rocket',
    'Select Spin Laser', 'Select Piercer', 'Select Nova', 'Select Arc chain', 'Select Orbitals',
  ]);
});

test.each([
  ['arc', 'Arc chain', 'Links: 3 → 4'],
  ['orbital', 'Orbitals', 'Satellites: 3 → 4'],
  ['spinLaser', 'Spin Laser', 'Rays: 2 → 3'],
] as const)('%s uses its actual count unit and immediate cadence preview', (attack, label, preview) => {
  const { view } = setup(purchaseTech({ ...createCampaignProgress(), credits: 1000 }, `${attack}-unlock`));
  fireEvent.press(view.getByRole('button', { name: `Select ${label} — Owned` }));
  expect(view.getByText(preview)).toBeTruthy();
  expect(view.getByText(/Fire rate: [\d.]+ → [\d.]+ volleys\/s/)).toBeTruthy();
});

test('unaffordable and maxed tracks explain their state without actionable purchases', () => {
  const { view, props } = setup({ ...createCampaignProgress(), credits: 0 });
  expect(view.getByText('Need 40 more credits')).toBeTruthy();
  expect(view.getByRole('button', { name: 'Upgrade · 40 credits — Pulse projectile count' })).toBeDisabled();
  fireEvent.press(view.getByRole('button', { name: 'Upgrade · 40 credits — Pulse projectile count' }));
  expect(props.onPurchase).not.toHaveBeenCalled();
  view.rerender(<CampaignArmory {...props} progress={{ ...props.progress, techRanks: { 'pulse-count': 5, 'pulse-speed': 10 } }}/>);
  expect(view.getAllByText('Maxed')).toHaveLength(2);
  expect(view.getByText('Projectiles: 6')).toBeTruthy();
  expect(view.getByText('Fire rate: 25 volleys/s')).toBeTruthy();
  expect(view.queryByRole('button', { name: /Upgrade · .* — Pulse/ })).toBeNull();
});

test('details are optional while full cadence and count rules remain available', () => {
  const { view } = setup();
  fireEvent.press(view.getByRole('button', { name: 'Weapon details + — Pulse' }));
  expect(view.getByText(CAMPAIGN_TECH_TREE.find(node => node.id === 'pulse-speed')!.detail)).toBeTruthy();
  fireEvent.press(view.getByRole('button', { name: 'Hide details − — Pulse' }));
  expect(view.queryByText(/Ten ranks shorten/)).toBeNull();
});

test('Defense is separate and communicates prerequisites, next shield values and purchase routing', () => {
  const { view, props } = setup();
  expect(view.queryByText('Aegis shield')).toBeNull();
  fireEvent.press(view.getByRole('button', { name: 'Defense' }));
  expect(view.queryByText('Projectiles: 1 → 2')).toBeNull();
  expect(view.getByText('Unlock Aegis shield to upgrade capacity and recharge.')).toBeTruthy();
  expect(view.queryByRole('button', { name: /Upgrade · .* — Aegis capacity/ })).toBeNull();
  fireEvent.press(view.getByRole('button', { name: 'Unlock · 55 credits — Aegis shield' }));
  expect(props.onPurchase).toHaveBeenCalledWith('shield-core');
  view.rerender(<CampaignArmory {...props} progress={purchaseTech(props.progress, 'shield-core')}/>);
  expect(view.getByText('Shield hits: 1 → 2')).toBeTruthy();
  expect(view.getByText('Recharge: 12 → 9 s')).toBeTruthy();
  fireEvent.press(view.getByRole('button', { name: 'Upgrade · 75 credits — Aegis regeneration' }));
  expect(props.onPurchase).toHaveBeenLastCalledWith('shield-regeneration');
});

test.each([[844, 390], [640, 320], [640, 272]])('landscape %i×%i uses independent selector/detail scrolling and adequate width', (width, height) => {
  jest.mocked(useWindowDimensions).mockReturnValue({ width, height, scale: 1, fontScale: 1 });
  const { view } = setup();
  expect(StyleSheet.flatten(view.getByTestId('armory-split').props.style).flexDirection).toBe('row');
  expect(StyleSheet.flatten(view.getByTestId('polygon-panic-campaign-armory').props.style).maxWidth).toBeGreaterThanOrEqual(900);
  const selector = within(view.getByTestId('armory-weapon-selector'));
  const detail = within(view.getByTestId('armory-weapon-detail'));
  expect(selector.queryByText('Projectiles: 1 → 2')).toBeNull();
  expect(detail.getByText('Projectiles: 1 → 2')).toBeTruthy();
  fireEvent.press(selector.getByRole('button', { name: /^Select Trident —/ }));
  expect(within(view.getByTestId('armory-weapon-detail')).getByRole('button', { name: 'Unlock · 30 credits — Trident unlock' })).toBeTruthy();
  for (const control of view.getAllByRole('button')) {
    expect(StyleSheet.flatten(control.props.style).minHeight).toBeGreaterThanOrEqual(48);
  }
});

test('Campaign options isolates reset and retains campaign guidance', () => {
  const { view } = setup();
  expect(view.queryByRole('button', { name: 'Reset campaign progress' })).toBeNull();
  fireEvent.press(view.getByRole('button', { name: 'Campaign options' }));
  expect(view.getByText(/1,000 escalating levels/)).toBeTruthy();
  expect(view.getByRole('button', { name: 'Reset campaign progress' })).toBeTruthy();
});

test('Campaign reset requires two distinct confirmations and explains Campaign-only loss', () => {
  const { view, onReset } = setup();
  openReset(view);
  expect(view.getByText(/Arcade scores, settings and other games are kept/)).toBeTruthy();
  expect(onReset).not.toHaveBeenCalled();
  fireEvent.press(view.getByRole('button', { name: 'Continue to final confirmation' }));
  expect(onReset).not.toHaveBeenCalled();
  fireEvent.press(view.getByRole('button', { name: 'Erase campaign and start at level 1' }));
  expect(onReset).toHaveBeenCalledTimes(1);
  expect(view.queryByRole('button', { name: 'Erase campaign and start at level 1' })).toBeNull();
});

test.each([1, 2])('Cancel at confirmation %i never resets', stage => {
  const { view, onReset } = setup();
  openReset(view);
  if (stage === 2) fireEvent.press(view.getByRole('button', { name: 'Continue to final confirmation' }));
  fireEvent.press(view.getByRole('button', { name: 'Cancel reset' }));
  expect(onReset).not.toHaveBeenCalled();
  expect(view.getByRole('header', { name: 'Campaign armory' })).toBeTruthy();
});

test('Android Back cancels reset; reopening clears stale confirmation and selection', () => {
  const { view, onReset, onClose, props } = setup();
  openReset(view);
  fireEvent.press(view.getByRole('button', { name: 'Continue to final confirmation' }));
  fireEvent(view.UNSAFE_getByType(Modal), 'requestClose');
  expect(onReset).not.toHaveBeenCalled();
  expect(onClose).not.toHaveBeenCalled();
  expect(view.getByRole('header', { name: 'Campaign armory' })).toBeTruthy();
  fireEvent.press(view.getByRole('button', { name: 'Reset campaign progress' }));
  fireEvent.press(view.getByRole('button', { name: 'Continue to final confirmation' }));
  view.rerender(<CampaignArmory {...props} visible={false}/>);
  view.rerender(<CampaignArmory {...props}/>);
  expect(view.queryByRole('button', { name: 'Erase campaign and start at level 1' })).toBeNull();
  expect(view.getByRole('button', { name: 'Weapons', selected: true })).toBeTruthy();
  fireEvent(view.UNSAFE_getByType(Modal), 'requestClose');
  expect(onClose).toHaveBeenCalledTimes(1);
});
