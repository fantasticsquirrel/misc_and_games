import { DomainError } from './errors.js';

export const DISCOVERY_PAGE_SIZE = 100;
export interface DiscoveryCursor { readonly createdAt: string; readonly id: string }

/** Keep the database's microsecond precision: rounding a cursor to JS milliseconds skips rows. */
export function validateDiscoveryCursor(cursor: DiscoveryCursor | undefined): void {
  if (cursor === undefined) return;
  if (!cursor || typeof cursor.createdAt !== 'string' || typeof cursor.id !== 'string'
    || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3,6}Z$/.test(cursor.createdAt)
    || !Number.isFinite(Date.parse(cursor.createdAt))
    || new Date(Date.parse(cursor.createdAt)).toISOString().slice(0, 23) !== cursor.createdAt.slice(0, 23)
    || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(cursor.id)) {
    throw new DomainError('invalid-request', 400);
  }
}

export function parseDiscoveryQuery(url: URL): DiscoveryCursor | undefined {
  if (!url.search) return undefined;
  if ([...url.searchParams.keys()].some(key => key !== 'beforeCreatedAt' && key !== 'beforeId')
    || url.searchParams.getAll('beforeCreatedAt').length !== 1 || url.searchParams.getAll('beforeId').length !== 1) {
    throw new DomainError('invalid-request', 400);
  }
  const cursor = { createdAt: url.searchParams.get('beforeCreatedAt')!, id: url.searchParams.get('beforeId')! };
  validateDiscoveryCursor(cursor);
  return cursor;
}
