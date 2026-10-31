import React from 'react';
import {act, fireEvent, render, waitFor} from '@testing-library/react-native';
import {AppState, Platform, type AppStateStatus} from 'react-native';
import {LanMultiplayerClient, type CredentialVault, type RequestTransport} from '@little-game-hub/multiplayer-client';
import {loadServerProfiles} from './credentials';
import {LocalNetworkScreen} from './LocalNetworkScreen';

jest.mock('./credentials', () => ({loadServerProfiles: jest.fn(async () => []), saveServerProfile: jest.fn(async () => {}), serverProfileKey: (profile: any) => `${profile.serverId}|${profile.connection.certificatePin}`}));
jest.mock('expo-camera', () => ({CameraView: (props: any) => {const {View} = require('react-native');return <View {...props}/>;}, useCameraPermissions: () => [{granted: true, canAskAgain: true}, jest.fn()]}));
const PIN = `sha256/${'A'.repeat(43)}=`, SERVER = `lgh_${'A'.repeat(43)}`, PROOF = `req_${'Q'.repeat(43)}`;
const identity = {protocolVersion: 3, serverId: SERVER, serverName: 'Home host', certificatePin: PIN, pairingApproval: true, games: [{gameId: 'chess.casual.v1', moduleVersion: '1.0.0', rulesVersion: 'casual-1', stateSchemaVersion: '1', playerCount: {min: 2, max: 2}, spectatorPolicy: 'allowed', clientCapabilities: ['square-board', 'chess-casual-v1']}]};
const originalPlatform = Platform.OS;
const qr = () => 'LGHSERVER1:' + JSON.stringify({host: '192.168.1.10', port: 8443, certificatePin: PIN, serverId: SERVER});
function harness() {
  const request = jest.fn(async (input: Parameters<RequestTransport['request']>[0]) => {
    if (input.path === '/v1/server') return {status: 200, body: identity};
    if (input.path === '/v1/pairing-requests') return {status: 201, body: {requestId: '11111111-1111-4111-8111-111111111111', comparisonCode: '035179', requestProof: PROOF, displayName: 'Alex', deviceLabel: 'Phone', expiresAt: new Date(Date.now() + 300_000).toISOString(), status: 'pending'}};
    if (input.path === '/v1/pairing-requests/cancel') return {status: 200, body: {cancelled: true}};
    throw Error('Unexpected UI test request');
  });
  const vault: CredentialVault = {load: jest.fn(async () => null), save: jest.fn(async () => undefined), remove: jest.fn(async () => undefined), removeIfMatches: jest.fn(async () => undefined)};
  const client = new LanMultiplayerClient(() => ({request, cancelAll() {}}), vault);
  const view = render(<LocalNetworkScreen client={client} gameId="chess.casual.v1" onClose={jest.fn()}/>);
  return {view, client, request, vault};
}
async function scan(h: ReturnType<typeof harness>) {
  await act(async () => {});fireEvent.press(h.view.getByRole('button', {name: 'Scan host QR code'}));
  fireEvent(h.view.getByTestId('pairing-camera'), 'onBarcodeScanned', {data: qr()});
  fireEvent.changeText(h.view.getByLabelText('Device name for QR pairing'), 'Phone');
  fireEvent.press(h.view.getByRole('button', {name: 'Connect to host'}));
  await waitFor(() => expect(h.view.getByTestId('lan-pairing-required')).toBeTruthy());
}
beforeEach(() => {Platform.OS = 'android';AppState.currentState = 'active';(loadServerProfiles as jest.Mock).mockResolvedValue([]);});
afterEach(() => {Platform.OS = originalPlatform;jest.restoreAllMocks();});
test('printed QR verifies the host but never silently creates or redeems a pairing', async () => {
  const h = harness();await scan(h);
  expect(h.request.mock.calls.map(([input]) => input.path)).toEqual(['/v1/server']);
  expect(h.view.getByRole('button', {name: 'Request host approval'})).toBeDisabled();expect(h.vault.save).not.toHaveBeenCalled();
  fireEvent.changeText(h.view.getByLabelText('Your name'), 'Alex');fireEvent.press(h.view.getByRole('button', {name: 'Request host approval'}));
  await waitFor(() => expect(h.view.getByTestId('lan-pairing-pending')).toBeTruthy());
  expect(h.view.getByLabelText('Host approval comparison code').props.children).toBe('035179');
  expect(h.view.getByText(/exact code, name and device/)).toBeTruthy();
  expect(JSON.stringify(h.view.toJSON())).not.toContain(PROOF);expect(h.vault.save).not.toHaveBeenCalled();
  fireEvent.press(h.view.getByRole('button', {name: 'Cancel approval request'}));
  await waitFor(() => expect(h.view.getByTestId('lan-pairing-required')).toBeTruthy());
  expect(h.request.mock.calls.filter(([input]) => input.path === '/v1/pairing-requests/cancel')).toHaveLength(1);
  h.view.unmount();h.client.changeServer();
});
test('a printed identity conflicting with saved trust stops before any request', async () => {
  (loadServerProfiles as jest.Mock).mockResolvedValue([{connection: {host: '192.168.1.10', port: 8443, certificatePin: PIN}, serverId: `lgh_${'B'.repeat(43)}`, serverName: 'Saved', displayName: 'Alex'}]);
  const h = harness();fireEvent.press(h.view.getByRole('button',{name:'Enter connection details manually'}));await waitFor(() => expect(h.view.getByLabelText('Private IPv4 address').props.value).toBe('192.168.1.10'));
  fireEvent.press(h.view.getByRole('button', {name: 'Scan host QR code'}));fireEvent(h.view.getByTestId('pairing-camera'), 'onBarcodeScanned', {data: qr()});fireEvent.press(h.view.getByRole('button', {name: 'Connect to host'}));
  expect(h.view.getByText(/does not match your saved server identity/)).toBeTruthy();expect(h.request).not.toHaveBeenCalled();expect(h.vault.load).not.toHaveBeenCalled();h.view.unmount();h.client.changeServer();
});
test('background abandons the pending approval view and clears its proof', async () => {
  const listeners: Array<(state: AppStateStatus) => void> = [];jest.spyOn(AppState, 'addEventListener').mockImplementation((_, listener) => {listeners.push(listener);return {remove: jest.fn()};});
  const h = harness();await scan(h);fireEvent.changeText(h.view.getByLabelText('Your name'), 'Alex');fireEvent.press(h.view.getByRole('button', {name: 'Request host approval'}));
  await waitFor(() => expect(h.view.queryByLabelText('Host approval comparison code')).not.toBeNull());
  act(() => {AppState.currentState = 'background';listeners.forEach(listener => listener('background'));});
  expect(h.client.getSnapshot().stage).toBe('pairing-required');expect(h.view.queryByLabelText('Host approval comparison code')).toBeNull();expect(h.vault.save).not.toHaveBeenCalled();h.view.unmount();h.client.changeServer();
});
