import React from 'react';
import { render } from '@testing-library/react-native';
import { Button, Copy } from '../ui';
import { BoardGameDialog } from './BoardGameDialog';

test('optional dialog footer remains outside the scrolling body', () => {
  const view = render(<BoardGameDialog
    title="Setup"
    onClose={jest.fn()}
    footer={<Button label="Confirm setup" onPress={jest.fn()} />}
  >
    <Copy>{'Long setup content '.repeat(200)}</Copy>
  </BoardGameDialog>);
  const footer = view.getByTestId('board-dialog-footer');
  expect(footer).toBeTruthy();
  expect(view.getByRole('button', { name: 'Confirm setup' })).toBeEnabled();
  expect(view.queryByRole('button', { name: 'Close' })).toBeNull();
});
