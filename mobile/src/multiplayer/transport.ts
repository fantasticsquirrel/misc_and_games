import { Platform } from 'react-native';
import type { RequestTransport, ServerConnection, TransportResponse } from '@little-game-hub/multiplayer-client';
import NativeLanClient from '../../modules/expo-lan-client/src';

let nextRequest = 0;

function requestId(): string {
  nextRequest = (nextRequest + 1) % 1_000_000;
  return `request_${Date.now()}_${nextRequest}`;
}

function decodedResponse(status: number, raw: string): TransportResponse {
  if (raw.length > 512 * 1024) throw new Error('Server response is too large');
  let body: unknown = null;
  if (raw) body = JSON.parse(raw) as unknown;
  return { status, body };
}

const MAX_RESPONSE_BYTES = 512 * 1024;
async function boundedJsonText(response: Response): Promise<string> {
  const contentType = response.headers.get('content-type')?.toLowerCase() ?? '';
  if (!contentType.startsWith('application/json')) throw new Error('Server response is not JSON');
  const declared = response.headers.get('content-length');
  if (declared && (!/^\d+$/.test(declared) || Number(declared) > MAX_RESPONSE_BYTES)) throw new Error('Server response is too large');
  if (!response.body) {
    if (!declared) throw new Error('Server response length is unavailable');
    const buffer = await response.arrayBuffer(); if (buffer.byteLength > MAX_RESPONSE_BYTES) throw new Error('Server response is too large');
    return new TextDecoder().decode(buffer);
  }
  const reader = response.body.getReader(), chunks: Uint8Array[] = []; let total = 0;
  try {
    for (;;) {
      const next = await reader.read(); if (next.done) break;
      total += next.value.byteLength;
      if (total > MAX_RESPONSE_BYTES) { await reader.cancel(); throw new Error('Server response is too large'); }
      chunks.push(next.value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(total); let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return new TextDecoder().decode(bytes);
}

class AndroidPinnedTransport implements RequestTransport {
  readonly active = new Set<string>();
  constructor(readonly connection: ServerConnection) {}

  async request(request: Parameters<RequestTransport['request']>[0]): Promise<TransportResponse> {
    const id = requestId();
    this.active.add(id);
    try {
      if (!NativeLanClient) throw new Error('Pinned Android transport is not linked in this build');
      NativeLanClient.beginRequest(id);
      const result = await NativeLanClient.requestAsync(
        id, this.connection.host, this.connection.port, this.connection.certificatePin,
        request.method, request.path, request.token ?? null,
        request.body === undefined ? null : JSON.stringify(request.body),
      );
      return decodedResponse(result.status, result.body);
    } finally {
      this.active.delete(id);
    }
  }

  cancelAll(): void {
    if (NativeLanClient) {
      for (const id of this.active) NativeLanClient.cancelRequest(id);
    }
    this.active.clear();
  }
}

class BrowserHttpsTransport implements RequestTransport {
  readonly active = new Set<AbortController>();
  constructor(readonly connection: ServerConnection) {}

  async request(request: Parameters<RequestTransport['request']>[0]): Promise<TransportResponse> {
    const controller = new AbortController();
    this.active.add(controller);
    const timeout = setTimeout(() => controller.abort(), 10_000);
    try {
      const response = await fetch(`https://${this.connection.host}:${this.connection.port}${request.path}`, {
        method: request.method,
        mode: 'cors',
        cache: 'no-store',
        credentials: 'omit',
        redirect: 'error',
        signal: controller.signal,
        headers: {
          Accept: 'application/json',
          ...(request.body === undefined ? {} : { 'Content-Type': 'application/json' }),
          ...(request.token ? { Authorization: `Bearer ${request.token}` } : {}),
        },
        ...(request.body === undefined ? {} : { body: JSON.stringify(request.body) }),
      });
      return decodedResponse(response.status, await boundedJsonText(response));
    } finally {
      clearTimeout(timeout);
      this.active.delete(controller);
    }
  }

  cancelAll(): void {
    for (const controller of this.active) controller.abort();
    this.active.clear();
  }
}

export function createPlatformTransport(connection: ServerConnection): RequestTransport {
  if (Platform.OS === 'android') return new AndroidPinnedTransport(connection);
  if (Platform.OS === 'web') return new BrowserHttpsTransport(connection);
  throw new Error('Pinned local-network transport is not available on this platform');
}
