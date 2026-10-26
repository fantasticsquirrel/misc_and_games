import React from 'react';
import { render } from '@testing-library/react-native';
import { CAPTURE_GLOBE_ICON_COLORS, CaptureGlobeIcon } from './CaptureGlobeIcon';
import { PreviewCaptureGlobe } from './PreviewCaptureGlobe';

test.each([48, 64, 128, 164])('keeps the original globe artwork square and vector-scaled at %ipx', size => {
  const view = render(<CaptureGlobeIcon size={size}/>);
  const icon = view.getByTestId('capture-globe-icon', { includeHiddenElements: true });
  expect(icon.props.width).toBe(size);
  expect(icon.props.height).toBe(size);
  expect(icon.props.minX).toBe(0);
  expect(icon.props.minY).toBe(0);
  expect(icon.props.vbWidth).toBe(160);
  expect(icon.props.vbHeight).toBe(160);
  for (const element of ['north-america', 'south-america', 'eurasia', 'africa', 'flag']) {
    expect(view.getByTestId(`capture-globe-${element}`, { includeHiddenElements: true })).toBeTruthy();
  }
});

test('hub artwork is decorative and does not steal touch or screen-reader focus from the game card', () => {
  const view = render(<PreviewCaptureGlobe/>);
  const preview = view.getByTestId('capture-globe-preview', { includeHiddenElements: true });
  expect(preview.props.accessible).toBe(false);
  expect(preview.props.accessibilityElementsHidden).toBe(true);
  expect(preview.props.importantForAccessibility).toBe('no-hide-descendants');
  expect(preview.props['aria-hidden']).toBe(true);
  expect(preview.props.pointerEvents).toBe('none');
  expect(view.queryAllByRole('button')).toHaveLength(0);
  expect(view.queryAllByRole('image')).toHaveLength(0);
  expect(view.queryByText('2–8 PLAYERS', { includeHiddenElements: true })).toBeNull();
});

test('coastlines and territory divisions stay legible without relying on the land colors alone', () => {
  const luminance = (hex: string) => {
    const rgb = [1, 3, 5].map(start => parseInt(hex.slice(start, start + 2), 16) / 255)
      .map(value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
    return rgb[0]! * 0.2126 + rgb[1]! * 0.7152 + rgb[2]! * 0.0722;
  };
  const contrast = (a: string, b: string) => {
    const values = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (values[0]! + 0.05) / (values[1]! + 0.05);
  };
  const { ink, paper, ocean, olive, gold, rust } = CAPTURE_GLOBE_ICON_COLORS;
  for (const land of [olive, gold, rust]) {
    expect(contrast(ink, land)).toBeGreaterThanOrEqual(3);
    expect(contrast(paper, land)).toBeGreaterThanOrEqual(3);
  }
  expect(contrast(ink, ocean)).toBeGreaterThanOrEqual(3);
  expect(contrast(ink, paper)).toBeGreaterThanOrEqual(3);
});
