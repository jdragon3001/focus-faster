import type { Context } from 'hono';

export interface PaginationParams {
  limit: number;
  offset: number;
  page: number;
}

export interface PaginatedMeta {
  total: number;
  page: number;
  limit: number;
  pages: number;
}

const MAX_LIMIT = 200;
const DEFAULT_LIMIT = 50;

export function parsePagination(c: Context, defaultLimit = DEFAULT_LIMIT): PaginationParams {
  const rawPage = c.req.query('page');
  const rawLimit = c.req.query('limit');

  const page = Math.max(1, parseInt(rawPage ?? '1', 10) || 1);
  const limit = Math.min(MAX_LIMIT, Math.max(1, parseInt(rawLimit ?? String(defaultLimit), 10) || defaultLimit));
  const offset = (page - 1) * limit;

  return { limit, offset, page };
}

export function paginatedResponse<T>(data: T[], total: number, page: number, limit: number) {
  return {
    success: true as const,
    data,
    meta: {
      total,
      page,
      limit,
      pages: Math.max(1, Math.ceil(total / limit)),
    },
  };
}
