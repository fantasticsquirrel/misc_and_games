import React from 'react';
import {BoardGameDialog} from '../components/board-games/BoardGameDialog';
import {Copy} from '../components/ui';
import type {PairingQr} from './pairingQr';

// Web preview deliberately stays manual: do not load a camera or remote WASM decoder.
export function PairingQrScanner({onClose}: {
  deviceLabel: string; onClose: () => void; onConfirm: (pairing: PairingQr, deviceLabel: string) => void;
}) {
  return <BoardGameDialog title="Use the Android app to scan" onClose={onClose} closeLabel="Use manual entry"><Copy>QR pairing is available in the Android app. In browser preview, enter the server details manually.</Copy></BoardGameDialog>;
}
