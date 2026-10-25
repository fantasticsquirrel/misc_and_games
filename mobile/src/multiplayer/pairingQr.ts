import type { ServerConnection } from '@little-game-hub/multiplayer-client';

export interface PairingQr {
  readonly connection: ServerConnection;
  readonly pairingCode: string;
  readonly expiresAt: number;
}

const PREFIX = 'LGHPAIR1:';
const FIELDS = ['certificatePin', 'expiresAt', 'host', 'pairingCode', 'port'];
const INVALID = 'This is not a supported Game Hub pairing QR. On the computer, choose Pair a phone and scan its new QR code.';

/** Parse data only: never open a scanned URL, contact a server, or echo a QR secret. */
export function parsePairingQr(input: string, now = Date.now()): PairingQr {
  if (typeof input !== 'string' || input.length > 1024 || !input.startsWith(PREFIX) || /[^\x20-\x7e]/.test(input)) throw new Error(INVALID);
  let value: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(input.slice(PREFIX.length));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || Object.keys(parsed).sort().join(',') !== FIELDS.join(',')
      // The host emits compact JSON with literal ASCII fields. Reject duplicate
      // decoded keys, alternate escaping and whitespace rather than interpreting
      // an ambiguous QR differently from another reader.
      || JSON.stringify(parsed) !== input.slice(PREFIX.length)) throw new Error();
    value = parsed as Record<string, unknown>;
  } catch { throw new Error(INVALID); }
  const {host, port, certificatePin, pairingCode, expiresAt} = value;
  if (typeof host !== 'string' || !/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)) throw new Error(INVALID);
  const octets = host.split('.').map(Number);
  if (octets.some((part, index) => part > 255 || String(part) !== host.split('.')[index])
    || !(octets[0] === 10 || (octets[0] === 172 && octets[1]! >= 16 && octets[1]! <= 31) || (octets[0] === 192 && octets[1] === 168))) throw new Error(INVALID);
  // The last base64 digit must have its two unused bits clear (a canonical 32-byte pin).
  if (typeof port !== 'number' || !Number.isInteger(port) || port < 1024 || port > 65535
    || typeof certificatePin !== 'string' || !/^sha256\/[A-Za-z0-9+/]{42}[AEIMQUYcgkosw048]=$/.test(certificatePin)
    || typeof pairingCode !== 'string' || !/^pair_[A-Za-z0-9_-]{43}$/.test(pairingCode)
    || typeof expiresAt !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(expiresAt)) throw new Error(INVALID);
  const expiry = Date.parse(expiresAt);
  if (!Number.isFinite(expiry) || new Date(expiry).toISOString() !== expiresAt) throw new Error(INVALID);
  if (expiry <= now) throw new Error('This pairing QR has expired. Ask the computer for a new QR code.');
  if (expiry > now + 15 * 60_000) throw new Error('This pairing QR has an unexpected expiry. Check the date and time on both devices, then request a new QR code.');
  return {connection: {host, port, certificatePin}, pairingCode, expiresAt: expiry};
}
