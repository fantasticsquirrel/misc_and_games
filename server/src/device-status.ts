import { chmod, lstat, realpath, unlink } from 'node:fs/promises';
import { createConnection, createServer, type Server, type Socket } from 'node:net';
import { dirname, isAbsolute, join } from 'node:path';
import type { DatabasePool as Pool } from './database-types.js';

/** Private local management only. This is deliberately not a LAN API. */
export const DEVICE_STATUS_SOCKET = '/run/little-game-hub-app/devices.sock';
export const DEVICE_STATUS_MAX_BYTES = 30 * 1024;
export const DEVICE_RECENT_REQUEST_MS = 30_000;
const REQUEST = Buffer.from('devices\n');
const MAX_DEVICES = 200;
const MAX_CONNECTIONS = 4;
const DEADLINE_MS = 5_000;

export interface DeviceConnectionObservation {
  readonly kind: 'socket' | 'request';
  readonly deviceId: string;
  readonly sessionId: string;
  readonly lastSeenAt: number;
}

export interface DeviceStatus {
  readonly name: string;
  readonly playerName: string;
  readonly paired: boolean;
  readonly connectionStatus: 'connected' | 'recently-active' | 'disconnected';
  readonly connections: number;
  readonly lastSeenAt: string;
  readonly lastRequestAt: string | null;
}

export interface DeviceStatusSnapshot {
  readonly version: 1;
  readonly observedAt: string;
  readonly devices: readonly DeviceStatus[];
  readonly truncated: boolean;
}

/** Names remain data, never markup, commands, paths, or logging fields. */
export async function deviceStatusSnapshot(
  pool: Pool,
  connections: () => readonly DeviceConnectionObservation[],
): Promise<DeviceStatusSnapshot> {
  const before = connections();
  const result = await pool.query<{
    id: string; label: string; display_name: string; revoked: boolean; last_seen_at: Date;
    current_sessions: string[];
  }>(
    `SELECT d.id, d.label, p.display_name, d.revoked_at IS NOT NULL AS revoked, d.last_seen_at,
            ARRAY(SELECT s.id::text FROM sessions s
                   WHERE s.device_id = d.id AND s.id = ANY($1::uuid[])
                     AND s.revoked_at IS NULL AND s.expires_at > clock_timestamp()
                     AND d.revoked_at IS NULL) AS current_sessions
       FROM devices d JOIN players p ON p.id = d.player_id
      ORDER BY (d.id = ANY($3::uuid[])) DESC, d.created_at, d.id LIMIT $2`,
    [[...new Set(before.map(connection => connection.sessionId))], MAX_DEVICES + 1,
      [...new Set(before.map(connection => connection.deviceId))]],
  );
  // A socket may close while PostgreSQL is answering. Never keep an earlier
  // OPEN observation after its close/error, stale pong, or transport shutdown.
  const after = connections();
  const rows = result.rows.slice(0, MAX_DEVICES);
  const devices = rows.map(row => {
    const observed = after.filter(connection => connection.deviceId === row.id
      && row.current_sessions.includes(connection.sessionId));
    const live = observed.filter(connection => connection.kind === 'socket');
    const recent = observed.filter(connection => connection.kind === 'request'
      && Date.now() - connection.lastSeenAt <= DEVICE_RECENT_REQUEST_MS);
    const lastSeenAt = Math.max(row.last_seen_at.getTime(), ...observed.map(connection => connection.lastSeenAt));
    const lastRequestAt = recent.length ? new Date(Math.max(...recent.map(connection => connection.lastSeenAt))).toISOString() : null;
    return {
      name: row.label, playerName: row.display_name, paired: !row.revoked,
      connectionStatus: live.length ? 'connected' as const : recent.length ? 'recently-active' as const : 'disconnected' as const,
      connections: live.length, lastSeenAt: new Date(lastSeenAt).toISOString(), lastRequestAt,
    };
  });
  const snapshot = { version: 1 as const, observedAt: new Date().toISOString(), devices,
    truncated: result.rows.length > MAX_DEVICES };
  // The admin boundary has a strict 32 KiB stdout pipe budget. Bound encoded
  // UTF-8 bytes too, not merely JavaScript characters or the number of rows.
  while (Buffer.byteLength(JSON.stringify(snapshot)) + 1 > DEVICE_STATUS_MAX_BYTES && devices.length) {
    devices.pop();
    snapshot.truncated = true;
  }
  return snapshot;
}

function validSnapshot(value: unknown): value is DeviceStatusSnapshot {
  const object = (item: unknown): item is Record<string, unknown> => !!item && typeof item === 'object' && !Array.isArray(item);
  const fields = (item: Record<string, unknown>, names: string[]) =>
    Object.keys(item).length === names.length && Object.keys(item).every(name => names.includes(name));
  const date = (item: unknown): item is string => typeof item === 'string'
    && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(item)
    && Number.isFinite(Date.parse(item)) && new Date(item).toISOString() === item;
  const name = (item: unknown, maximum: number) => typeof item === 'string' && item.length > 0
    && item.length <= maximum && !/[\u0000-\u001f\u007f]/.test(item);
  if (!object(value) || !fields(value, ['version', 'observedAt', 'devices', 'truncated'])
    || value.version !== 1 || !date(value.observedAt) || typeof value.truncated !== 'boolean'
    || !Array.isArray(value.devices) || value.devices.length > MAX_DEVICES) return false;
  const observedAt = Date.parse(value.observedAt);
  return value.devices.every(device => {
    if (!object(device) || !fields(device, ['name', 'playerName', 'paired', 'connectionStatus', 'connections', 'lastSeenAt', 'lastRequestAt'])
      || !name(device.name, 64) || !name(device.playerName, 40) || typeof device.paired !== 'boolean'
      || !Number.isSafeInteger(device.connections) || Number(device.connections) < 0
      || !date(device.lastSeenAt) || !(device.lastRequestAt === null || date(device.lastRequestAt))) return false;
    if (device.lastRequestAt !== null && (Date.parse(device.lastRequestAt) > observedAt
      || Date.parse(device.lastRequestAt) > Date.parse(device.lastSeenAt))) return false;
    if (!device.paired && (device.connectionStatus !== 'disconnected' || device.connections !== 0 || device.lastRequestAt !== null)) return false;
    if (device.connectionStatus === 'connected') return Number(device.connections) > 0;
    if (device.connectionStatus === 'recently-active') return device.connections === 0 && device.lastRequestAt !== null
      && observedAt - Date.parse(device.lastRequestAt) <= DEVICE_RECENT_REQUEST_MS;
    return device.connectionStatus === 'disconnected' && device.connections === 0 && device.lastRequestAt === null;
  });
}

/** Persist only observed authenticated traffic, coalesced once per heartbeat. */
export async function recordDeviceActivity(pool: Pool, activity: readonly DeviceConnectionObservation[]): Promise<void> {
  if (!activity.length) return;
  await pool.query(
    `UPDATE devices d SET last_seen_at = GREATEST(d.last_seen_at, recent.last_seen_at)
       FROM (SELECT s.device_id, MAX(a.seen_at) AS last_seen_at
               FROM unnest($1::uuid[], $2::timestamptz[]) AS a(session_id, seen_at)
               JOIN sessions s ON s.id = a.session_id
              WHERE s.revoked_at IS NULL AND s.expires_at > clock_timestamp()
              GROUP BY s.device_id) AS recent
      WHERE d.id = recent.device_id AND d.revoked_at IS NULL`,
    [activity.map(value => value.sessionId), activity.map(value => new Date(value.lastSeenAt).toISOString())],
  );
}

async function checkedPrivateDirectory(socketPath: string): Promise<void> {
  if (!isAbsolute(socketPath) || join(dirname(socketPath), 'devices.sock') !== socketPath) {
    throw new Error('Invalid private devices socket path');
  }
  const directory = dirname(socketPath);
  const info = await lstat(directory);
  if (!info.isDirectory() || info.isSymbolicLink() || await realpath(directory) !== directory
    || info.uid !== process.geteuid?.() || (info.mode & 0o777) !== 0o700) {
    throw new Error('Devices runtime directory must be canonical, service-owned and mode 0700');
  }
  let ancestor = dirname(directory);
  while (true) {
    const stat = await lstat(ancestor);
    if (!stat.isDirectory() || stat.isSymbolicLink() || await realpath(ancestor) !== ancestor
      || (stat.uid !== 0 && stat.uid !== process.geteuid?.())
      || ((stat.mode & 0o022) !== 0 && (stat.mode & 0o1000) === 0)) {
      throw new Error('Devices runtime has an unsafe ancestor directory');
    }
    const parent = dirname(ancestor);
    if (parent === ancestor) break;
    ancestor = parent;
  }
}

async function checkedSocket(socketPath: string): Promise<void> {
  await checkedPrivateDirectory(socketPath);
  const info = await lstat(socketPath);
  if (!info.isSocket() || info.isSymbolicLink() || info.uid !== process.geteuid?.() || (info.mode & 0o777) !== 0o600) {
    throw new Error('Devices socket must be service-owned and mode 0600');
  }
}

async function removeStaleSocket(socketPath: string): Promise<void> {
  try { await checkedSocket(socketPath); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
    throw error;
  }
  // Never unlink a live server's socket. An old owned socket is removable only
  // after the kernel positively reports that no listener owns it.
  await new Promise<void>((resolve, reject) => {
    const probe = createConnection(socketPath);
    const timer = setTimeout(() => { probe.destroy(); reject(new Error('Existing devices socket is indeterminate')); }, 500);
    probe.once('connect', () => { clearTimeout(timer); probe.destroy(); reject(new Error('Devices socket is already active')); });
    probe.once('error', error => {
      clearTimeout(timer);
      if ((error as NodeJS.ErrnoException).code === 'ECONNREFUSED') resolve();
      else reject(error);
    });
  });
  await checkedSocket(socketPath);
  await unlink(socketPath);
}

export class DeviceStatusServer {
  readonly #server: Server;
  readonly #clients = new Set<Socket>();
  readonly #tasks = new Set<Promise<void>>();
  #closing = false;
  #owned = false;

  // Path injection is an in-process test seam only. Production uses the fixed
  // path and neither CLI argv nor environment can override it.
  constructor(readonly snapshot: () => Promise<DeviceStatusSnapshot>, readonly socketPath = DEVICE_STATUS_SOCKET) {
    this.#server = createServer(socket => this.#accept(socket));
  }

  async listen(): Promise<void> {
    if (this.#closing || this.#owned) throw new Error('Devices listener is closed or already listening');
    await checkedPrivateDirectory(this.socketPath);
    await removeStaleSocket(this.socketPath);
    await new Promise<void>((resolve, reject) => {
      this.#server.once('error', reject);
      this.#server.listen(this.socketPath, () => { this.#server.off('error', reject); resolve(); });
    });
    this.#owned = true;
    await chmod(this.socketPath, 0o600);
  }

  #accept(socket: Socket): void {
    if (this.#closing || this.#clients.size >= MAX_CONNECTIONS || this.#tasks.size >= MAX_CONNECTIONS) { socket.destroy(); return; }
    this.#clients.add(socket);
    let input = Buffer.alloc(0);
    let requested = false;
    // An absolute deadline, not a sliding socket timeout: a slow sender cannot
    // retain an authorized query or database task indefinitely.
    const timer = setTimeout(() => socket.destroy(), DEADLINE_MS);
    socket.on('error', () => undefined);
    socket.once('close', () => { clearTimeout(timer); this.#clients.delete(socket); });
    socket.on('data', chunk => {
      if (requested || input.length + chunk.length > REQUEST.length) { socket.destroy(); return; }
      input = Buffer.concat([input, chunk]);
      if (!REQUEST.subarray(0, input.length).equals(input)) { socket.destroy(); return; }
      if (input.length !== REQUEST.length) return;
      requested = true;
      const task = Promise.resolve().then(() => this.snapshot()).then(snapshot => {
        const encoded = JSON.stringify(snapshot) + '\n';
        if (!socket.destroyed && Buffer.byteLength(encoded) <= DEVICE_STATUS_MAX_BYTES) socket.end(encoded);
        else socket.destroy();
      }).catch(() => { socket.destroy(); });
      this.#tasks.add(task);
      void task.finally(() => this.#tasks.delete(task));
    });
  }

  async close(): Promise<void> {
    this.#closing = true;
    for (const socket of this.#clients) socket.destroy();
    if (this.#server.listening) await new Promise<void>(resolve => this.#server.close(() => resolve()));
    await Promise.allSettled([...this.#tasks]);
    if (this.#owned) {
      this.#owned = false;
      try {
        await checkedSocket(this.socketPath);
        await unlink(this.socketPath);
      } catch (error) {
        // Node normally removes its Unix listener on close already.
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      }
    }
  }
}

export async function readDeviceStatus(socketPath = DEVICE_STATUS_SOCKET): Promise<string> {
  await checkedSocket(socketPath);
  return new Promise<string>((resolve, reject) => {
    const socket = createConnection(socketPath);
    const chunks: Buffer[] = [];
    let bytes = 0;
    let finished = false;
    const finish = (error?: Error) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      socket.destroy();
      if (error) reject(error);
      else {
        try {
          const response = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks));
          if (!response.endsWith('\n') || response.indexOf('\n') !== response.length - 1) throw new Error();
          const parsed: unknown = JSON.parse(response);
          if (!validSnapshot(parsed)) throw new Error();
          // Emit only the validated object, never an untrusted raw byte stream
          // that could contain shadowed duplicate fields or invalid UTF-8.
          resolve(JSON.stringify(parsed) + '\n');
        } catch { reject(new Error('Invalid private devices response')); }
      }
    };
    const timer = setTimeout(() => finish(new Error('Devices snapshot timed out')), DEADLINE_MS);
    socket.once('connect', () => socket.write(REQUEST));
    socket.on('data', chunk => {
      bytes += chunk.length;
      if (bytes > DEVICE_STATUS_MAX_BYTES) finish(new Error('Devices snapshot exceeded its byte limit'));
      else chunks.push(chunk);
    });
    socket.once('error', error => finish(error));
    socket.once('end', () => finish());
    socket.once('close', () => { if (!finished) finish(new Error('Devices snapshot interrupted')); });
  });
}
