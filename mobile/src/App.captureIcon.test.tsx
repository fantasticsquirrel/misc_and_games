import React from 'react';
import { act, fireEvent, render, within } from '@testing-library/react-native';
import { AppState } from 'react-native';
import App from './App';
import { createStore } from './storage/store';

afterEach(() => jest.restoreAllMocks());

test('Capture hub uses the globe icon and accurate metadata, and still launches and returns normally', async () => {
  AppState.currentState = 'active';
  jest.spyOn(require('react-native'), 'useWindowDimensions').mockReturnValue({ width: 390, height: 844, scale: 1, fontScale: 1 });
  const store = createStore({ getItem: async () => null, setItem: async () => {} });
  const view = render(<App store={store}/>);
  await view.findByRole('button', { name: /^(?:Play|Continue) Capture\ the\ Globe$/ });
  const card = within(view.getByTestId('game-card-capture-globe'));
  expect(card.getByText('2–8 players · Earth + Shattered · 5 AI levels')).toBeTruthy();
  expect(card.getByTestId('capture-globe-icon', { includeHiddenElements: true })).toBeTruthy();
  expect(card.queryByTestId('capture-globe-icon')).toBeNull();
  expect(card.getAllByRole('button')).toHaveLength(1);
  expect(card.getByRole('header', { name: 'Capture the Globe' })).toBeTruthy();

  await act(async () => { fireEvent.press(card.getByRole('button', { name: /^(?:Play|Continue) Capture\ the\ Globe$/ })); });
  expect(view.getByTestId('capture-globe-screen')).toBeTruthy();
  expect(view.queryByTestId('capture-globe-icon', { includeHiddenElements: true })).toBeNull();
  await act(async () => { fireEvent.press(view.getByRole('button', { name: 'Menu' })); });
  await act(async () => { fireEvent.press(view.getByRole('button', { name: 'All games' })); });
  expect(view.getByTestId('capture-globe-icon', { includeHiddenElements: true })).toBeTruthy();
  expect(view.getByRole('button', { name: /^(?:Play|Continue) Capture\ the\ Globe$/ })).toBeEnabled();
});
