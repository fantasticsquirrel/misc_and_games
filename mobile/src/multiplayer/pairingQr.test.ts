import {parsePairingQr} from './pairingQr';

const now = Date.parse('2026-10-25T22:00:00.000Z');
const good = {host: '192.168.1.10', port: 8443, certificatePin: `sha256/${'A'.repeat(43)}=`, pairingCode: `pair_${'A'.repeat(43)}`, expiresAt: new Date(now + 300_000).toISOString()};
const encode = (value: unknown) => 'LGHPAIR1:' + JSON.stringify(value);
test('imports the full connection and existing single-use bootstrap without interpreting a URL', () => {
  expect(parsePairingQr(encode(good), now)).toEqual({connection: {host: good.host, port: good.port, certificatePin: good.certificatePin}, pairingCode: good.pairingCode, expiresAt: now + 300_000});
});
test.each(['10.2.3.4', '172.16.0.2', '172.31.255.254', '192.168.255.254'])('accepts canonical RFC1918 address %s', host => {
  expect(parsePairingQr(encode({...good, host}), now).connection.host).toBe(host);
});
test.each(['127.0.0.1', '0.0.0.0', '8.8.8.8', '169.254.2.1', '172.15.0.1', '172.32.0.1', 'localhost', '192.168.001.10', '192.168.256.1', '192.168.1.10/path', '192.168.1.10:8443', '::1', ' 192.168.1.10'])('rejects unsafe/noncanonical address %s', host => {
  expect(() => parsePairingQr(encode({...good, host}), now)).toThrow('not a supported');
});
test.each([0, 443, 65536, 8443.5, '8443', null])('rejects malformed port %s', port => {
  expect(() => parsePairingQr(encode({...good, port}), now)).toThrow();
});
test.each([
  {...good, certificatePin: 'short'}, {...good, certificatePin: `sha256/${'A'.repeat(42)}B=`}, {...good, pairingCode: '123456'},
  {...good, pairingCode: good.pairingCode + '\n'}, {...good, expiresAt: '2026-02-30T22:05:00.000Z'}, {...good, expiresAt: '2026-10-25T22:05:00Z'},
  {...good, token: 'unexpected'}, {...good, host: undefined}, null, [], 'https://example.com',
])('rejects malformed or extended schema without including bearer data', value => {
  try {parsePairingQr(encode(value), now); throw Error('Unexpected success');} catch (error) {expect((error as Error).message).not.toContain(good.pairingCode);expect((error as Error).message).toContain('not a supported');}
});
test.each(['https://example.com/?code=secret', 'LGHPAIR2:' + JSON.stringify(good), 'LGHPAIR1:{bad', 'LGHPAIR1:' + 'x'.repeat(1025), encode(good) + '\n'])('refuses non-envelope input', raw => expect(() => parsePairingQr(raw, now)).toThrow());
test('refuses expired, exactly expired, unbounded and clock-skewed QR codes', () => {
  for (const delta of [-1, 0]) expect(() => parsePairingQr(encode({...good, expiresAt: new Date(now + delta).toISOString()}), now)).toThrow('expired');
  expect(() => parsePairingQr(encode({...good, expiresAt: new Date(now + 900_001).toISOString()}), now)).toThrow('date and time');
});


test('rejects duplicate keys, escaped duplicate keys and noncanonical JSON without exposing credentials', () => {
  const ordinary = encode(good);
  const variants = [
    ordinary.replace('"host":', '"host":"192.168.1.20","host":'),
    ordinary.replace('"host":', '"ho\\u0073t":"192.168.1.20","host":'),
    ordinary.replace('"host":', '"ho\\u0073t":'),
    ordinary.replace('{', '{ '),
    ordinary.replace('8443', '8443.0'),
    ordinary.replace('sha256/', 'sha256\\/'),
  ];
  for (const raw of variants) {
    try {parsePairingQr(raw, now);throw Error('Unexpected success');} catch (error) {expect((error as Error).message).toContain('not a supported');expect((error as Error).message).not.toContain(good.pairingCode);}
  }
});
