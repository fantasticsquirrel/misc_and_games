import test from 'node:test';
import assert from 'node:assert/strict';
import { X509Certificate } from 'node:crypto';
import { prepareHostIdentity, publicHostIdentity, validateHostIdentity } from '../src/android-host/identity.js';

test('Android identity has valid self-signature, IP SAN, no CA and stable key on address change', async () => {
  const identity = await prepareHostIdentity('192.168.1.8');
  const cert = new X509Certificate(identity.tlsCertPem);
  assert.equal(cert.checkIP('192.168.1.8'), '192.168.1.8');
  assert.equal(cert.checkIP('192.168.1.9'), undefined);
  assert.equal(cert.ca, false);
  assert.ok(cert.verify(cert.publicKey));
  assert.deepEqual(validateHostIdentity(identity), identity);
  assert.deepEqual(await prepareHostIdentity('192.168.1.8', identity), identity);
  const moved = await prepareHostIdentity('192.168.1.9', identity);
  assert.deepEqual(publicHostIdentity(moved), publicHostIdentity(identity));
  assert.equal(moved.credentialHashKeyBase64,identity.credentialHashKeyBase64);
  assert.equal(new X509Certificate(moved.tlsCertPem).checkIP('192.168.1.9'),'192.168.1.9');
  await assert.rejects(prepareHostIdentity('8.8.8.8'));
  assert.throws(()=>validateHostIdentity({...identity,tlsKeyPem:'bad'}));
});
