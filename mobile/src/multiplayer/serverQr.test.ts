import {isServerQr, parseHostQr, parseServerQr} from './pairingQr';

const metadata = {host: '192.168.1.10', port: 8443, certificatePin: `sha256/${'A'.repeat(43)}=`, serverId: `lgh_${'A'.repeat(43)}`};
const encode = (value: unknown) => 'LGHSERVER1:' + JSON.stringify(value);
test('reusable QR contains public identity only and has no time-limited credential', () => {
  const expected = {connection: {host: metadata.host, port: metadata.port, certificatePin: metadata.certificatePin}, serverId: metadata.serverId};
  expect(parseServerQr(encode(metadata))).toEqual(expected);
  expect(parseHostQr(encode(metadata), 0)).toEqual(expected);
  expect(parseHostQr(encode(metadata), 8_000_000_000_000)).toEqual(expected);
  expect(isServerQr(expected)).toBe(true);
});
test('server ID is bound to the exact certificate public key digest', () => {
  const certificatePin = `sha256/${'+/'.repeat(21)}A=`;
  expect(parseServerQr(encode({...metadata, certificatePin, serverId: `lgh_${'-_'.repeat(21)}A`})).serverId).toBe(`lgh_${'-_'.repeat(21)}A`);
  expect(() => parseServerQr(encode({...metadata, serverId: `lgh_${'B'.repeat(43)}`}))).toThrow();
});
test.each([
  {...metadata, host: 'example.local'}, {...metadata, host: '127.0.0.1'}, {...metadata, host: '8.8.8.8'},
  {...metadata, host: '192.168.001.1'}, {...metadata, host: '192.168.1.10/path'},
  {...metadata, port: 443}, {...metadata, port: '8443'}, {...metadata, port: 65536},
  {...metadata, certificatePin: `sha256/${'A'.repeat(42)}B=`},
  {...metadata, pairingCode: `pair_${'X'.repeat(43)}`}, {...metadata, expiresAt: '2099-01-01T00:00:00.000Z'},
])('rejects invalid or secret-bearing server QR %#', value => expect(() => parseServerQr(encode(value))).toThrow());
test('rejects ambiguous, non-compact or unversioned input without echoing input', () => {
  for (const raw of [encode(metadata) + '\n', encode(metadata).replace('"host":', '"host":"10.0.0.1","host":'), encode(metadata).replace('"port":', ' "port":'), 'https://evil.example/secret', 'LGHSERVER2:' + JSON.stringify(metadata)]) {
    try {parseHostQr(raw); throw Error('unexpected success');} catch (error) {expect((error as Error).message).toContain('not a supported');expect((error as Error).message).not.toContain(raw);}
  }
});
