import {
  X509Certificate,
  createPrivateKey,
  createPublicKey,
  timingSafeEqual,
  type KeyObject,
} from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, open, realpath } from 'node:fs/promises';
import { dirname, isAbsolute, normalize } from 'node:path';
import type { SecureContextOptions } from 'node:tls';
import { ProductionNetworkPolicy, isCanonicalRfc1918Ipv4 } from './network-policy.js';

const MAX_CONFIG_BYTES = 64 * 1024;
const MAX_CERTIFICATE_BYTES = 64 * 1024;
const MAX_PRIVATE_KEY_BYTES = 32 * 1024;
const AMBIENT_DATABASE_VARIABLES = new Set([
  'DATABASE_URL', 'PGAPPNAME', 'PGCHANNELBINDING', 'PGCLIENTENCODING', 'PGCONNECT_TIMEOUT', 'PGDATABASE',
  'PGGSSLIB', 'PGGSSENCMODE', 'PGHOST', 'PGHOSTADDR', 'PGKRBSRVNAME', 'PGLOCALEDIR', 'PGOPTIONS',
  'PGPASSFILE', 'PGPASSWORD', 'PGPORT', 'PGREQUIRESSL', 'PGSERVICE', 'PGSERVICEFILE', 'PGSSLCERT',
  'PGSSLCOMPRESSION', 'PGSSLCRL', 'PGSSLCRLDIR', 'PGSSLKEY', 'PGSSLMINPROTOCOLVERSION', 'PGSSLMODE',
  'PGSSLROOTCERT', 'PGTARGETSESSIONATTRS', 'PGTZ', 'PGUSER',
]);

export const PRODUCTION_ACKNOWLEDGEMENT = 'I_ACKNOWLEDGE_PRIVATE_LAN_LISTENING';

export interface ProductionConfig {
  readonly schemaVersion: 1;
  readonly mode: 'production-lan';
  readonly serverName: string;
  readonly network: {
    readonly interfaceName: string;
    readonly bindAddress: string;
    readonly allowedSubnet: string;
    readonly port: number;
    readonly allowedOrigin: string;
  };
  readonly tls: {
    readonly certificateFile: string;
    readonly privateKeyFile: string;
  };
  readonly secrets: {
    readonly credentialHashKeyFile: string;
  };
  readonly database: ProductionDatabaseConfig;
}

export interface ProductionDatabaseConfig {
  readonly socketDirectory: string;
  readonly port: number;
  readonly database: string;
  readonly user: string;
  readonly maxConnections: number;
  readonly connectTimeoutMs: number;
  readonly queryTimeoutMs: number;
}

export interface LoadedProductionConfig {
  readonly config: ProductionConfig;
  readonly networkPolicy: ProductionNetworkPolicy;
  readonly tls: Pick<SecureContextOptions, 'key' | 'cert'>;
  readonly credentialHashKey: Buffer;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function exactKeys(value: Record<string, unknown>, expected: readonly string[]): void {
  const actual = Object.keys(value).sort();
  const wanted = [...expected].sort();
  if (actual.length !== wanted.length || actual.some((key, index) => key !== wanted[index])) {
    throw new Error(`Configuration keys must be exactly: ${wanted.join(', ')}`);
  }
}

function checkedAbsolutePath(value: unknown, label: string): string {
  if (typeof value !== 'string' || !isAbsolute(value) || normalize(value) !== value || value.includes('\0')) {
    throw new Error(`${label} must be a normalized absolute path`);
  }
  return value;
}

function checkedIdentifier(value: unknown, label: string): string {
  if (typeof value !== 'string' || !/^[A-Za-z_][A-Za-z0-9_.-]{0,62}$/.test(value)) {
    throw new Error(`${label} must be an explicit bounded identifier`);
  }
  return value;
}

function checkedInteger(value: unknown, label: string, minimum: number, maximum: number): number {
  if (!Number.isInteger(value) || Number(value) < minimum || Number(value) > maximum) {
    throw new Error(`${label} is out of range`);
  }
  return Number(value);
}

async function readCheckedFile(
  path: string,
  options: { readonly label: string; readonly maximumBytes: number; readonly private: boolean },
): Promise<Buffer> {
  const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW).catch(() => {
    throw new Error(`${options.label} cannot be opened without following symlinks`);
  });
  try {
    const [stat, resolved] = await Promise.all([handle.stat(), realpath(path)]);
    if (resolved !== path || !stat.isFile() || stat.nlink !== 1) {
      throw new Error(`${options.label} must be one regular non-linked file at its canonical path`);
    }
    if (stat.size < 1 || stat.size > options.maximumBytes) throw new Error(`${options.label} size is invalid`);
    if (options.private && (stat.mode & 0o077) !== 0) throw new Error(`${options.label} must not grant group or other permissions`);
    const effectiveUid = process.geteuid?.();
    if (options.private && effectiveUid !== undefined && stat.uid !== effectiveUid) {
      throw new Error(`${options.label} must be owned by the service user`);
    }
    if (options.private) await assertSafePrivateAncestors(path, options.label, effectiveUid);

    // Never use readFile after the size check: a concurrently growing file
    // could otherwise bypass the configured bound. Read at most bound + 1 and
    // require the open file's identity and size to remain stable.
    const bytes = Buffer.alloc(options.maximumBytes + 1);
    let offset = 0;
    while (offset < bytes.length) {
      const result = await handle.read(bytes, offset, bytes.length - offset, offset);
      if (result.bytesRead === 0) break;
      offset += result.bytesRead;
    }
    if (offset > options.maximumBytes) throw new Error(`${options.label} size is invalid`);
    const finalStat = await handle.stat();
    if (finalStat.dev !== stat.dev || finalStat.ino !== stat.ino || finalStat.size !== stat.size || offset !== stat.size) {
      throw new Error(`${options.label} changed while it was being read`);
    }
    return bytes.subarray(0, offset);
  } finally {
    await handle.close();
  }
}

async function assertSafePrivateAncestors(path: string, label: string, effectiveUid: number | undefined): Promise<void> {
  let current = dirname(path);
  while (true) {
    const [stat, resolved] = await Promise.all([lstat(current), realpath(current)]).catch(() => {
      throw new Error(`${label} has an unavailable ancestor directory`);
    });
    if (resolved !== current || stat.isSymbolicLink() || !stat.isDirectory()) {
      throw new Error(`${label} ancestors must be canonical real directories`);
    }
    const trustedOwner = effectiveUid === undefined || stat.uid === effectiveUid || stat.uid === 0;
    const writableByOthers = (stat.mode & 0o022) !== 0;
    const sticky = (stat.mode & 0o1000) !== 0;
    if (!trustedOwner || (writableByOthers && !sticky)) {
      throw new Error(`${label} has an unsafe writable or untrusted ancestor directory`);
    }
    const parent = dirname(current);
    if (parent === current) break;
    current = parent;
  }
}

export async function assertPrivateSocketDirectory(path: string): Promise<void> {
  checkedAbsolutePath(path, 'Database socket directory');
  const [stat, resolved] = await Promise.all([lstat(path), realpath(path)]).catch(() => {
    throw new Error('Database socket directory is unavailable');
  });
  if (resolved !== path || stat.isSymbolicLink() || !stat.isDirectory()) {
    throw new Error('Database socket directory must be one canonical real directory');
  }
  if ((stat.mode & 0o007) !== 0) throw new Error('Database socket directory must not be accessible to other users');
}

function validateAllowedOrigin(originValue: unknown): string {
  if (typeof originValue !== 'string') throw new Error('Allowed Origin must be explicit');
  let origin: URL;
  try {
    origin = new URL(originValue);
  } catch {
    throw new Error('Allowed Origin is invalid');
  }
  if (origin.protocol !== 'https:' || origin.origin !== originValue || origin.username || origin.password
    || origin.pathname !== '/' || origin.search || origin.hash || !isCanonicalRfc1918Ipv4(origin.hostname)) {
    throw new Error('Allowed Origin must be one exact HTTPS origin using canonical RFC1918 IPv4');
  }
  return originValue;
}

function parseConfig(raw: unknown): ProductionConfig {
  if (!isObject(raw)) throw new Error('Configuration must be one JSON object');
  exactKeys(raw, ['schemaVersion', 'mode', 'serverName', 'network', 'tls', 'secrets', 'database']);
  if (raw.schemaVersion !== 1 || raw.mode !== 'production-lan') throw new Error('Unsupported production configuration mode/version');
  if (typeof raw.serverName !== 'string') throw new Error('Server name is required');
  const serverName = raw.serverName.normalize('NFKC').trim();
  if (serverName !== raw.serverName || !serverName || serverName.length > 64 || /[\u0000-\u001f\u007f]/.test(serverName)) {
    throw new Error('Server name must be normalized, trimmed, and bounded');
  }
  if (!isObject(raw.network)) throw new Error('Network configuration is required');
  exactKeys(raw.network, ['interfaceName', 'bindAddress', 'allowedSubnet', 'port', 'allowedOrigin']);
  if (typeof raw.network.interfaceName !== 'string' || typeof raw.network.bindAddress !== 'string'
    || typeof raw.network.allowedSubnet !== 'string') throw new Error('Explicit network selection is required');
  const port = checkedInteger(raw.network.port, 'Network port', 1024, 65535);
  const allowedOrigin = validateAllowedOrigin(raw.network.allowedOrigin);

  if (!isObject(raw.tls)) throw new Error('TLS configuration is required');
  exactKeys(raw.tls, ['certificateFile', 'privateKeyFile']);
  if (!isObject(raw.secrets)) throw new Error('Secret configuration is required');
  exactKeys(raw.secrets, ['credentialHashKeyFile']);
  if (!isObject(raw.database)) throw new Error('Database configuration is required');
  exactKeys(raw.database, [
    'socketDirectory', 'port', 'database', 'user', 'maxConnections', 'connectTimeoutMs', 'queryTimeoutMs',
  ]);

  return {
    schemaVersion: 1,
    mode: 'production-lan',
    serverName,
    network: {
      interfaceName: raw.network.interfaceName,
      bindAddress: raw.network.bindAddress,
      allowedSubnet: raw.network.allowedSubnet,
      port,
      allowedOrigin,
    },
    tls: {
      certificateFile: checkedAbsolutePath(raw.tls.certificateFile, 'TLS certificate file'),
      privateKeyFile: checkedAbsolutePath(raw.tls.privateKeyFile, 'TLS private-key file'),
    },
    secrets: {
      credentialHashKeyFile: checkedAbsolutePath(raw.secrets.credentialHashKeyFile, 'Credential hash-key file'),
    },
    database: {
      socketDirectory: checkedAbsolutePath(raw.database.socketDirectory, 'Database socket directory'),
      port: checkedInteger(raw.database.port, 'Database port', 1, 65535),
      database: checkedIdentifier(raw.database.database, 'Database name'),
      user: checkedIdentifier(raw.database.user, 'Database user'),
      maxConnections: checkedInteger(raw.database.maxConnections, 'Database maximum connections', 1, 64),
      connectTimeoutMs: checkedInteger(raw.database.connectTimeoutMs, 'Database connection timeout', 100, 10_000),
      queryTimeoutMs: checkedInteger(raw.database.queryTimeoutMs, 'Database query timeout', 100, 10_000),
    },
  };
}

function validateKeyStrength(key: KeyObject): void {
  const details = key.asymmetricKeyDetails;
  if (key.asymmetricKeyType === 'rsa' || key.asymmetricKeyType === 'rsa-pss') {
    if ((details?.modulusLength ?? 0) < 2048) throw new Error('TLS RSA private key must contain at least 2048 bits');
    return;
  }
  if (key.asymmetricKeyType === 'ec') {
    if (!['prime256v1', 'secp384r1', 'secp521r1'].includes(String(details?.namedCurve))) {
      throw new Error('TLS EC private key uses an unsupported curve');
    }
    return;
  }
  if (key.asymmetricKeyType !== 'ed25519') throw new Error('TLS private-key algorithm is unsupported');
}

export function validateTlsMaterial(
  certificateBytes: Buffer,
  privateKeyBytes: Buffer,
  expectedIp: string,
  now = new Date(),
): Pick<SecureContextOptions, 'key' | 'cert'> {
  let certificate: X509Certificate;
  let privateKey: KeyObject;
  try {
    certificate = new X509Certificate(certificateBytes);
    privateKey = createPrivateKey(privateKeyBytes);
  } catch {
    throw new Error('TLS certificate/private key is not valid PEM material');
  }
  const notBefore = Date.parse(certificate.validFrom);
  const notAfter = Date.parse(certificate.validTo);
  if (!Number.isFinite(notBefore) || !Number.isFinite(notAfter) || now.getTime() < notBefore || now.getTime() >= notAfter) {
    throw new Error('TLS certificate is not currently valid');
  }
  if (certificate.checkIP(expectedIp) !== expectedIp) {
    throw new Error('TLS certificate must contain the exact bind address as an IP SAN');
  }
  validateKeyStrength(privateKey);
  const certificatePublic = certificate.publicKey.export({ type: 'spki', format: 'der' });
  const keyPublic = createPublicKey(privateKey).export({ type: 'spki', format: 'der' });
  if (certificatePublic.length !== keyPublic.length || !timingSafeEqual(certificatePublic, keyPublic)) {
    throw new Error('TLS certificate and private key do not match');
  }
  return { cert: certificateBytes, key: privateKeyBytes };
}

export function assertNoAmbientDatabaseConfiguration(environment: NodeJS.ProcessEnv = process.env): void {
  const present = Object.keys(environment).filter(name => AMBIENT_DATABASE_VARIABLES.has(name));
  if (present.length > 0) throw new Error(`Ambient database configuration is forbidden: ${present.sort().join(', ')}`);
}

export async function loadProductionConfig(
  configPath: string,
  interfaces?: NodeJS.Dict<import('node:os').NetworkInterfaceInfo[]>,
): Promise<LoadedProductionConfig> {
  return loadCheckedProductionConfig(configPath, interfaces, true);
}

/** Validate existing configuration/identities for read-only repair review.
 * This does not establish socket availability or database/server readiness.
 * All serving and pairing callers must retain loadProductionConfig instead.
 */
export async function loadProductionConfigMaterial(
  configPath: string,
  interfaces?: NodeJS.Dict<import('node:os').NetworkInterfaceInfo[]>,
): Promise<LoadedProductionConfig> {
  return loadCheckedProductionConfig(configPath, interfaces, false);
}

async function loadCheckedProductionConfig(
  configPath: string,
  interfaces: NodeJS.Dict<import('node:os').NetworkInterfaceInfo[]> | undefined,
  requireSocket: boolean,
): Promise<LoadedProductionConfig> {
  const canonicalPath = checkedAbsolutePath(configPath, 'Production config file');
  const bytes = await readCheckedFile(canonicalPath, {
    label: 'Production config file', maximumBytes: MAX_CONFIG_BYTES, private: true,
  });
  let raw: unknown;
  try {
    raw = JSON.parse(bytes.toString('utf8'));
  } catch {
    throw new Error('Production config must contain valid JSON');
  }
  const config = parseConfig(raw);
  const networkPolicy = ProductionNetworkPolicy.create(config.network, interfaces);
  if (!networkPolicy.allowsSource(new URL(config.network.allowedOrigin).hostname)) {
    throw new Error('Allowed Origin and bind address must share the allowed subnet');
  }
  if (requireSocket) await assertPrivateSocketDirectory(config.database.socketDirectory);
  const [certificate, privateKey, credentialHashKey] = await Promise.all([
    readCheckedFile(config.tls.certificateFile, {
      label: 'TLS certificate file', maximumBytes: MAX_CERTIFICATE_BYTES, private: false,
    }),
    readCheckedFile(config.tls.privateKeyFile, {
      label: 'TLS private-key file', maximumBytes: MAX_PRIVATE_KEY_BYTES, private: true,
    }),
    readCheckedFile(config.secrets.credentialHashKeyFile, {
      label: 'Credential hash-key file', maximumBytes: 32, private: true,
    }),
  ]);
  if (credentialHashKey.length !== 32) throw new Error('Credential hash key must contain exactly 32 raw bytes');
  return {
    config,
    networkPolicy,
    tls: validateTlsMaterial(certificate, privateKey, config.network.bindAddress),
    credentialHashKey,
  };
}
