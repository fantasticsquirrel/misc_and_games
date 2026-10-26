import React, {useEffect, useRef, useState} from 'react';
import {AppState, StyleSheet, TextInput, View} from 'react-native';
import {CameraView, useCameraPermissions} from 'expo-camera';
import {BoardGameDialog} from '../components/board-games/BoardGameDialog';
import {Button, Copy, colors} from '../components/ui';
import {isServerQr, parseHostQr, type HostQr} from './pairingQr';

/** Mounted only after Scan is chosen. Scanned credentials never leave memory. */
export function PairingQrScanner({deviceLabel, onClose, onConfirm}: {
  deviceLabel: string; onClose: () => void; onConfirm: (pairing: HostQr, deviceLabel: string) => void;
}) {
  const [permission, requestPermission] = useCameraPermissions();
  const [pairing, setPairing] = useState<HostQr | null>(null);
  const [label, setLabel] = useState(deviceLabel);
  const [error, setError] = useState<string | null>(null);
  const [requesting, setRequesting] = useState(false);
  const [cameraFailed, setCameraFailed] = useState(false);
  const [remaining, setRemaining] = useState(0);
  const pending = useRef<HostQr | null>(null);
  const alive = useRef(true), accepted = useRef(false), submitting = useRef(false), permissionBusy = useRef(false);
  const closeRef = useRef(onClose); closeRef.current = onClose;
  useEffect(() => {
    alive.current = true; accepted.current = false;
    const subscription = AppState.addEventListener('change', state => {
      if (state !== 'active') { alive.current = false; accepted.current = true; pending.current = null; setPairing(null); closeRef.current(); }
    });
    return () => { alive.current = false; accepted.current = true; pending.current = null; subscription.remove(); };
  }, []);
  useEffect(() => {
    if (!pairing || isServerQr(pairing)) return;
    const tick = () => {
      if (pending.current !== pairing) return;
      const seconds = Math.ceil((pairing.expiresAt - Date.now()) / 1000);
      if (seconds <= 0) { pending.current = null; setPairing(null); accepted.current = false; setError('This pairing QR has expired. Ask the computer for a new QR code.'); }
      else setRemaining(seconds);
    };
    tick(); const timer = setInterval(tick, 1000); return () => clearInterval(timer);
  }, [pairing]);
  const close = () => { alive.current = false; accepted.current = true; pending.current = null; setPairing(null); onClose(); };
  const request = async () => {
    if (permissionBusy.current || !alive.current) return;
    permissionBusy.current = true; setRequesting(true); setError(null);
    try { await requestPermission(); }
    catch { if (alive.current) setError('Camera access could not be requested. You can enter the server details manually instead.'); }
    finally { permissionBusy.current = false; if (alive.current) setRequesting(false); }
  };
  const scan = ({data}: {data: string}) => {
    if (!alive.current || accepted.current || submitting.current) return;
    try {
      const parsed = parseHostQr(data); pending.current = parsed; accepted.current = true; setError(null); setPairing(parsed);
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'That QR code could not be read. Request a new pairing QR on the computer.'); }
  };
  const confirm = () => {
    if (!alive.current || submitting.current || !pairing || pending.current !== pairing || !label.trim()) return;
    if (!isServerQr(pairing) && Date.now() >= pairing.expiresAt) { pending.current = null; setPairing(null); accepted.current = false; setError('This pairing QR has expired. Ask the computer for a new QR code.'); return; }
    submitting.current = true; const scanned = pairing; pending.current = null; setPairing(null); onConfirm(scanned, label.trim());
  };
  return <BoardGameDialog title={pairing ? isServerQr(pairing) ? 'Connect to this host?' : 'Link this device?' : 'Scan the host QR'} onClose={close} closeLabel="Cancel scan">
    {error && <Copy accessibilityLiveRegion="polite" style={local.error}>{error}</Copy>}
    {pairing ? <>
      <Copy>Only continue if this QR comes from your own Game Hub Host computer or its trusted printout.</Copy>
      <Copy style={local.label}>Server address</Copy><Copy selectable>{pairing.connection.host}:{pairing.connection.port}</Copy>
      <Copy style={local.label}>Certificate identity (not a password)</Copy><Copy selectable style={local.pin}>{pairing.connection.certificatePin}</Copy>
      <Copy>{isServerQr(pairing) ? 'This reusable QR contains no password. The app checks this server identity first. A saved pairing is reused; a new device must request approval on the host.' : 'The app will check this certificate before sending the one-time pairing code. The code is not saved. A saved pairing for this same server is reused.'}</Copy>
      <Copy style={local.label}>Device name</Copy><TextInput accessibilityLabel="Device name for QR pairing" value={label} onChangeText={setLabel} maxLength={64} autoCorrect={false} style={local.input}/>
      {!isServerQr(pairing) && <Copy accessibilityLiveRegion="polite">QR expires in {remaining} seconds.</Copy>}
      <Button label={isServerQr(pairing) ? "Connect to host" : "Link this device"} disabled={!label.trim()} onPress={confirm}/>
      <Button label="Scan a different QR" secondary onPress={() => {pending.current = null; setPairing(null); accepted.current = false; setError(null);}}/>
    </> : permission?.granted && !cameraFailed ? <>
      <Copy>Scan your trusted host printout, or on the computer choose Game Hub Host → Pair a phone. Nothing connects until you review and confirm.</Copy>
      <View style={local.camera}><CameraView testID="pairing-camera" style={StyleSheet.absoluteFill} facing="back" barcodeScannerSettings={{barcodeTypes: ['qr']}} onBarcodeScanned={scan} onMountError={() => {if (!alive.current || accepted.current) return; setCameraFailed(true); setError('The camera is unavailable. You can enter the server details manually instead.');}}/></View>
      <Copy>No photos, video or audio are recorded or uploaded.</Copy>
    </> : <>
      <Copy>Camera access is used only while this scanner is open, to read your computer’s pairing QR. No photos, video or audio are saved or uploaded.</Copy>
      {cameraFailed ? null : permission?.canAskAgain === false ? <Copy>Camera permission is off. You can enable Camera for Game Hub in Android Settings, or use manual entry without camera access.</Copy> : <Button label={requesting ? 'Requesting camera…' : 'Allow camera to scan'} disabled={requesting || !permission} onPress={() => {void request();}}/>}
    </>}
    {!pairing && <Button label="Use manual entry instead" secondary onPress={close}/>}
  </BoardGameDialog>;
}
const local = StyleSheet.create({camera: {height: 280, borderRadius: 12, overflow: 'hidden', backgroundColor: '#17281f'}, label: {fontWeight: '800'}, pin: {fontSize: 12}, input: {borderWidth: 1, borderColor: colors.line, borderRadius: 9, padding: 10, color: colors.ink}, error: {color: '#8c350e'}});
