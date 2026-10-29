import { createHash, createPrivateKey, createPublicKey, generateKeyPair, randomBytes, sign, X509Certificate } from 'node:crypto';
import { promisify } from 'node:util';
import { isCanonicalRfc1918Ipv4 } from '../network-policy.js';

/** Secret identity travels only over app-private IPC and is encrypted by Android Keystore before acknowledgment. */
export interface HostIdentity {
  readonly version: 1;
  readonly tlsKeyPem: string;
  readonly tlsCertPem: string;
  readonly credentialHashKeyBase64: string;
}
const pair = promisify(generateKeyPair);
const cat = (...values: Buffer[]) => Buffer.concat(values);
function der(tag: number, value: Buffer): Buffer {
  const length: number[] = [];
  for (let n = value.length; n > 0; n >>>= 8) length.unshift(n & 255);
  return cat(Buffer.from([tag, ...(value.length < 128 ? [value.length] : [0x80 | length.length, ...length])]), value);
}
const seq = (...values: Buffer[]) => der(0x30, cat(...values));
const oid = (hex: string) => der(0x06, Buffer.from(hex, 'hex'));
const integer = (bytes: Buffer) => der(0x02, bytes[0]! & 0x80 ? cat(Buffer.from([0]), bytes) : bytes);
const algorithm = () => seq(oid('2a864886f70d01010b'), der(0x05, Buffer.alloc(0))); // sha256WithRSAEncryption
const name = () => seq(der(0x31, seq(oid('550403'), der(0x0c, Buffer.from('Little Game Hub')))));
const time = (date: Date) => der(0x18, Buffer.from(date.toISOString().replace(/[-:]/g, '').replace(/T/, '').replace(/\.\d{3}Z$/, 'Z')));
function extension(id: string, value: Buffer, critical = false): Buffer {
  return seq(oid(id), ...(critical ? [der(0x01, Buffer.from([255]))] : []), der(0x04, value));
}

/** Small fixed-shape DER encoder, not an ASN.1 parser. IP SAN is essential to existing native hostname verification. */
function issueCertificate(keyPem: string, host: string, now: number): string {
  const key = createPrivateKey(keyPem), publicKey = createPublicKey(key);
  const serial = randomBytes(16); serial[0] = serial[0]! & 0x7f; serial[0] = serial[0]! | 1;
  const extensions = seq(
    extension('551d13', seq(), true), // BasicConstraints CA=false
    extension('551d0f', der(0x03, Buffer.from([5, 0xa0])), true), // digitalSignature + keyEncipherment
    extension('551d25', seq(oid('2b06010505070301'))), // serverAuth
    extension('551d11', seq(der(0x87, Buffer.from(host.split('.').map(Number))))),
  );
  const tbs = seq(der(0xa0, integer(Buffer.from([2]))), integer(serial), algorithm(), name(),
    seq(time(new Date(now - 300_000)), time(new Date(now + 365 * 86_400_000))), name(),
    publicKey.export({type:'spki',format:'der'}) as Buffer, der(0xa3, extensions));
  const certificate = seq(tbs, algorithm(), der(0x03, cat(Buffer.from([0]), sign('sha256', tbs, key))));
  return `-----BEGIN CERTIFICATE-----\n${certificate.toString('base64').match(/.{1,64}/g)!.join('\n')}\n-----END CERTIFICATE-----\n`;
}

export function validateHostIdentity(value: unknown): HostIdentity {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid encrypted host identity');
  const v = value as Record<string, unknown>;
  if (Object.keys(v).sort().join(',') !== 'credentialHashKeyBase64,tlsCertPem,tlsKeyPem,version'
    || v.version !== 1 || typeof v.tlsKeyPem !== 'string' || v.tlsKeyPem.length > 8192
    || typeof v.tlsCertPem !== 'string' || v.tlsCertPem.length > 8192
    || typeof v.credentialHashKeyBase64 !== 'string'
    || !/^[A-Za-z0-9+/]{43}=$/.test(v.credentialHashKeyBase64)) throw new Error('Invalid encrypted host identity');
  const key = createPrivateKey(v.tlsKeyPem), cert = new X509Certificate(v.tlsCertPem);
  if (key.asymmetricKeyType !== 'rsa' || (key.asymmetricKeyDetails?.modulusLength ?? 0) < 2048
    || !cert.checkPrivateKey(key) || !cert.verify(cert.publicKey) || cert.ca
    || Buffer.from(v.credentialHashKeyBase64, 'base64').length !== 32) throw new Error('Invalid encrypted host identity');
  return v as unknown as HostIdentity;
}

export async function prepareHostIdentity(host: string, existing?: unknown, now = Date.now()): Promise<HostIdentity> {
  if (!isCanonicalRfc1918Ipv4(host)) throw new Error('Host identity requires private IPv4');
  if (existing !== undefined && existing !== null) {
    const identity = validateHostIdentity(existing), cert = new X509Certificate(identity.tlsCertPem);
    if (cert.checkIP(host) === host && Date.parse(cert.validFrom) <= now && Date.parse(cert.validTo) > now + 86_400_000) return identity;
    return {...identity, tlsCertPem:issueCertificate(identity.tlsKeyPem, host, now)};
  }
  const generated = await pair('rsa', {modulusLength:2048});
  const tlsKeyPem = generated.privateKey.export({type:'pkcs8',format:'pem'}).toString();
  return {version:1,tlsKeyPem,tlsCertPem:issueCertificate(tlsKeyPem,host,now),credentialHashKeyBase64:randomBytes(32).toString('base64')};
}

export function publicHostIdentity(identity: HostIdentity): {certificatePin:string;serverId:string} {
  const cert = new X509Certificate(identity.tlsCertPem);
  const digest = createHash('sha256').update(cert.publicKey.export({type:'spki',format:'der'})).digest();
  return {certificatePin:`sha256/${digest.toString('base64')}`,serverId:`lgh_${digest.toString('base64url')}`};
}
