import React from 'react';
import {act, fireEvent, render} from '@testing-library/react-native';
import {AppState, type AppStateStatus} from 'react-native';
import {PairingQrScanner} from './PairingQrScanner';

const mockPermission = {granted: true, canAskAgain: true};
const mockRequest = jest.fn(async () => mockPermission);
jest.mock('expo-camera', () => ({
  CameraView: (props: any) => {const {View} = require('react-native'); return <View {...props}/>;},
  useCameraPermissions: () => [mockPermission, mockRequest],
}));
const pairingCode = `pair_${'A'.repeat(43)}`;
const qr = (extra = {}) => 'LGHPAIR1:' + JSON.stringify({host: '192.168.1.10', port: 8443, certificatePin: `sha256/${'A'.repeat(43)}=`, pairingCode, expiresAt: new Date(Date.now() + 300_000).toISOString(), ...extra});
const setup = () => {const onConfirm = jest.fn(), onClose = jest.fn(); return {...render(<PairingQrScanner deviceLabel="Family tablet" onClose={onClose} onConfirm={onConfirm}/>), onClose, onConfirm};};
beforeEach(() => {mockPermission.granted = true;mockPermission.canAskAgain = true;mockRequest.mockClear();AppState.currentState = 'active';});
afterEach(() => {jest.useRealTimers();jest.restoreAllMocks();});

test('scan is QR-only, never records and pauses camera for explicit host confirmation', () => {
  const view = setup();const camera = view.getByTestId('pairing-camera');
  expect(camera.props.barcodeScannerSettings).toEqual({barcodeTypes: ['qr']});expect(mockRequest).not.toHaveBeenCalled();
  const scan = camera.props.onBarcodeScanned;
  act(() => {scan({data: qr()});scan({data: qr({host: '192.168.1.20'})});});
  expect(view.queryByTestId('pairing-camera')).toBeNull();expect(view.getByText('192.168.1.10:8443')).toBeTruthy();expect(view.onConfirm).not.toHaveBeenCalled();
  expect(JSON.stringify(view.toJSON())).not.toContain(pairingCode);
  fireEvent.changeText(view.getByLabelText('Device name for QR pairing'), 'My tablet');
  const confirm = view.getByRole('button', {name: 'Link this device'});fireEvent.press(confirm);fireEvent.press(confirm);
  expect(view.onConfirm).toHaveBeenCalledTimes(1);expect(view.onConfirm.mock.calls[0][0].pairingCode).toBe(pairingCode);expect(view.onConfirm.mock.calls[0][1]).toBe('My tablet');view.unmount();
});
test('permission is requested only after explicit camera button and is single-flight', async () => {
  mockPermission.granted = false;let finish!: () => void;mockRequest.mockImplementationOnce(() => new Promise(resolve => {finish = () => resolve(mockPermission);}));
  const view = setup();expect(mockRequest).not.toHaveBeenCalled();expect(view.queryByTestId('pairing-camera')).toBeNull();
  const button = view.getByRole('button', {name: 'Allow camera to scan'});fireEvent.press(button);fireEvent.press(button);expect(mockRequest).toHaveBeenCalledTimes(1);
  fireEvent.press(view.getByRole('button', {name: 'Cancel scan'}));expect(view.onClose).toHaveBeenCalledTimes(1);view.unmount();await act(async () => finish());expect(view.onConfirm).not.toHaveBeenCalled();
});
test('permanent permission denial offers manual fallback without another prompt', () => {
  mockPermission.granted = false;mockPermission.canAskAgain = false;const view = setup();
  expect(view.getByText(/Android Settings/)).toBeTruthy();expect(view.queryByRole('button', {name: 'Allow camera to scan'})).toBeNull();
  fireEvent.press(view.getByRole('button', {name: 'Use manual entry instead'}));expect(view.onClose).toHaveBeenCalledTimes(1);expect(mockRequest).not.toHaveBeenCalled();view.unmount();
});
test('malformed scans are rejected without echoing their data and can be retried', () => {
  const view = setup();fireEvent(view.getByTestId('pairing-camera'), 'onBarcodeScanned', {data: 'https://bad.example/' + pairingCode});
  expect(view.getByText(/not a supported Game Hub pairing QR/)).toBeTruthy();expect(JSON.stringify(view.toJSON())).not.toContain(pairingCode);expect(view.onConfirm).not.toHaveBeenCalled();
  fireEvent(view.getByTestId('pairing-camera'), 'onBarcodeScanned', {data: qr()});expect(view.getByText('192.168.1.10:8443')).toBeTruthy();
  fireEvent.press(view.getByRole('button', {name: 'Scan a different QR'}));expect(view.getByTestId('pairing-camera')).toBeTruthy();view.unmount();
});
test('expiry drops pending credential and cannot submit an old confirmation', () => {
  jest.useFakeTimers();const view = setup();fireEvent(view.getByTestId('pairing-camera'), 'onBarcodeScanned', {data: qr({expiresAt: new Date(Date.now() + 1500).toISOString()})});
  act(() => jest.advanceTimersByTime(2000));expect(view.queryByRole('button', {name: 'Link this device'})).toBeNull();expect(view.getByText(/has expired/)).toBeTruthy();expect(view.onConfirm).not.toHaveBeenCalled();view.unmount();
});
test('background and Cancel discard a pending QR and ignore late scanner callbacks', () => {
  let stateListener!: (state: AppStateStatus) => void;
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_, listener) => {stateListener = listener;return {remove: jest.fn()};});
  const view = setup(), scan = view.getByTestId('pairing-camera').props.onBarcodeScanned;
  act(() => scan({data: qr()}));act(() => stateListener('background'));
  expect(view.onClose).toHaveBeenCalledTimes(1);act(() => scan({data: qr()}));expect(view.queryByRole('button', {name: 'Link this device'})).toBeNull();expect(view.onConfirm).not.toHaveBeenCalled();view.unmount();
});
test('camera failure exposes manual entry without leaking native diagnostics', () => {
  const view = setup();fireEvent(view.getByTestId('pairing-camera'), 'onMountError', {message: pairingCode});
  expect(view.queryByTestId('pairing-camera')).toBeNull();expect(view.getByText(/camera is unavailable/)).toBeTruthy();expect(JSON.stringify(view.toJSON())).not.toContain(pairingCode);view.unmount();
});


test('a stale confirmation callback cannot link a QR after choosing to rescan', () => {
  const view = setup();fireEvent(view.getByTestId('pairing-camera'), 'onBarcodeScanned', {data: qr()});
  const oldButton = view.getByRole('button', {name: 'Link this device'});
  fireEvent.press(view.getByRole('button', {name: 'Scan a different QR'}));fireEvent.press(oldButton);
  expect(view.onConfirm).not.toHaveBeenCalled();expect(view.getByTestId('pairing-camera')).toBeTruthy();view.unmount();
});

test('public reusable QR pauses for review without expiry or automatic pairing', () => {
  jest.useFakeTimers();const view = setup();
  const metadata = {host: '192.168.1.10', port: 8443, certificatePin: `sha256/${'A'.repeat(43)}=`, serverId: `lgh_${'A'.repeat(43)}`};
  fireEvent(view.getByTestId('pairing-camera'), 'onBarcodeScanned', {data: 'LGHSERVER1:' + JSON.stringify(metadata)});
  expect(view.queryByTestId('pairing-camera')).toBeNull();expect(view.getByText(/contains no password/)).toBeTruthy();
  expect(view.queryByText(/QR expires/)).toBeNull();expect(view.onConfirm).not.toHaveBeenCalled();
  act(() => jest.advanceTimersByTime(901_000));
  fireEvent.press(view.getByRole('button', {name: 'Connect to host'}));
  expect(view.onConfirm).toHaveBeenCalledTimes(1);
  expect(view.onConfirm.mock.calls[0][0]).toEqual({connection: {host: metadata.host, port: metadata.port, certificatePin: metadata.certificatePin}, serverId: metadata.serverId});
  expect(JSON.stringify(view.onConfirm.mock.calls[0])).not.toContain('pair_');view.unmount();
});
