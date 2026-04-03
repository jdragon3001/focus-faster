import { describe, it, expect } from 'vitest';
import { parsePagination, paginatedResponse } from '../../src/lib/pagination.js';
import type { Context } from 'hono';

/** Minimal Context mock — only the slice parsePagination actually uses. */
function makeCtx(params: Record<string, string | undefined>): Context {
  return {
    req: {
      query: (key: string) => params[key],
    },
  } as unknown as Context;
}

describe('parsePagination', () => {
  it('returns defaults when no query params are provided', () => {
    const result = parsePagination(makeCtx({}));
    expect(result.page).toBe(1);
    expect(result.limit).toBe(50);
    expect(result.offset).toBe(0);
  });

  it('parses custom page and limit', () => {
    const result = parsePagination(makeCtx({ page: '3', limit: '25' }));
    expect(result.page).toBe(3);
    expect(result.limit).toBe(25);
    expect(result.offset).toBe(50); // (3-1)*25
  });

  it('clamps limit to max 200', () => {
    const result = parsePagination(makeCtx({ limit: '999' }));
    expect(result.limit).toBe(200);
  });

  it('falls back to default limit when limit=0 (parsed as falsy)', () => {
    // parseInt('0') === 0, which is falsy, so || defaultLimit kicks in
    const result = parsePagination(makeCtx({ limit: '0' }));
    expect(result.limit).toBe(50);
  });

  it('clamps negative limit to 1 (truthy parseInt, but Math.max(1,-x))', () => {
    // parseInt('-10') = -10, which is truthy → no fallback
    // Math.max(1, -10) = 1
    const result = parsePagination(makeCtx({ limit: '-10' }));
    expect(result.limit).toBe(1);
  });

  it('falls back to default limit when limit is NaN', () => {
    // parseInt('abc') = NaN, NaN is falsy → || defaultLimit = 50
    const result = parsePagination(makeCtx({ limit: 'abc' }));
    expect(result.limit).toBe(50);
  });

  it('clamps page to minimum of 1 when page=0 (falsy parseInt)', () => {
    // parseInt('0') = 0, falsy → || 1 → Math.max(1, 1) = 1
    const result = parsePagination(makeCtx({ page: '0' }));
    expect(result.page).toBe(1);
  });

  it('clamps negative page to minimum of 1', () => {
    // parseInt('-5') = -5, truthy → no fallback, but Math.max(1, -5) = 1
    const result = parsePagination(makeCtx({ page: '-5' }));
    expect(result.page).toBe(1);
  });

  it('falls back to page 1 when page is NaN', () => {
    const result = parsePagination(makeCtx({ page: 'bogus' }));
    expect(result.page).toBe(1);
  });

  it('respects a custom defaultLimit argument', () => {
    const result = parsePagination(makeCtx({}), 10);
    expect(result.limit).toBe(10);
  });

  it('computes correct offset for page 2 with limit 10', () => {
    const result = parsePagination(makeCtx({ page: '2', limit: '10' }));
    expect(result.offset).toBe(10); // (2-1)*10
  });

  it('computes correct offset for page 1 (always 0)', () => {
    const result = parsePagination(makeCtx({ page: '1', limit: '100' }));
    expect(result.offset).toBe(0);
  });
});

describe('paginatedResponse', () => {
  it('wraps data with correct meta structure', () => {
    const result = paginatedResponse(['a', 'b'], 10, 1, 5);
    expect(result.success).toBe(true);
    expect(result.data).toEqual(['a', 'b']);
    expect(result.meta.total).toBe(10);
    expect(result.meta.page).toBe(1);
    expect(result.meta.limit).toBe(5);
    expect(result.meta.pages).toBe(2); // ceil(10/5)
  });

  it('returns pages=1 when total=0', () => {
    const result = paginatedResponse([], 0, 1, 50);
    // Math.max(1, Math.ceil(0/50)) = Math.max(1, 0) = 1
    expect(result.meta.pages).toBe(1);
    expect(result.meta.total).toBe(0);
  });

  it('rounds page count up (ceiling division)', () => {
    // 11 items, 5 per page → ceil(11/5) = 3 pages
    const result = paginatedResponse([], 11, 1, 5);
    expect(result.meta.pages).toBe(3);
  });

  it('returns exactly pages=1 when data fits in one page', () => {
    const result = paginatedResponse([1, 2, 3], 3, 1, 50);
    expect(result.meta.pages).toBe(1);
  });

  it('sets success to true always', () => {
    const result = paginatedResponse([], 0, 1, 50);
    expect(result.success).toBe(true);
  });

  it('includes an empty data array when none provided', () => {
    const result = paginatedResponse([], 0, 1, 50);
    expect(result.data).toEqual([]);
  });

  it('passes through arbitrary data types', () => {
    const items = [{ id: '1' }, { id: '2' }];
    const result = paginatedResponse(items, 2, 1, 10);
    expect(result.data).toEqual(items);
  });
});
