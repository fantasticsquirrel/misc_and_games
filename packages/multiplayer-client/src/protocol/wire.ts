import { ClientError } from '../errors.js';

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

export interface TransportResponse {
  readonly status: number;
  readonly body: unknown;
}

export interface RequestTransport {
  request(request: {
    readonly method: 'GET' | 'POST' | 'PUT';
    readonly path: string;
    readonly token?: string;
    readonly body?: unknown;
  }): Promise<TransportResponse>;
  cancelAll(): void;
}

export function responseBody(response: TransportResponse): unknown {
  if (response.status < 200 || response.status >= 300) {
    const code = record(response.body) && record(response.body.error) && typeof response.body.error.code === 'string' ? response.body.error.code : `http-${response.status}`;
    throw new ClientError(code, response.status);
  }
  return response.body;
}

const MAX_REVISION = 2_147_483_647;
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const ACTOR = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

export function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// Only listed keys may appear; each parser still checks required fields.
export function exact(value: Record<string, unknown>, keys: readonly string[]): boolean {
  return Object.keys(value).every(key => keys.includes(key));
}

export function actorIds(value: unknown): value is string[] {
  return Array.isArray(value) && value.length <= 16 && value.every(item => typeof item === 'string' && ACTOR.test(item));
}

export function boundedInteger(value: unknown, minimum: number, maximum: number): boolean {
  return Number.isSafeInteger(value) && Number(value) >= minimum && Number(value) <= maximum;
}

export function revision(value: unknown): value is number {
  return Number.isSafeInteger(value) && Number(value) >= 0 && Number(value) <= MAX_REVISION;
}

export function hasOnlyExactKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  return Object.keys(value).length === keys.length && exact(value, keys);
}

export function isJson(value: unknown, depth = 0, count = { value: 0 }): value is Json {
  if (++count.value > 2048 || depth > 16) return false;
  if (value === null || typeof value === 'boolean') return true;
  if (typeof value === 'string') return value.length <= 16_384;
  if (typeof value === 'number') return Number.isFinite(value);
  if (Array.isArray(value)) return value.length <= 512 && value.every(item => isJson(item, depth + 1, count));
  if (!record(value) || Object.keys(value).length > 128) return false;
  return Object.entries(value).every(([key, item]) => !['__proto__', 'prototype', 'constructor'].includes(key)
    && key.length <= 128 && isJson(item, depth + 1, count));
}
