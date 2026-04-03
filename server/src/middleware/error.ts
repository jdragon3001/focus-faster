import type { ErrorHandler } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { logger } from '../lib/logger.js';

export const errorHandler: ErrorHandler = (err, c) => {
  if (err instanceof HTTPException) {
    return c.json(
      { success: false, error: err.message },
      { status: err.status },
    );
  }

  const requestId = c.get('requestId' as never) as string | undefined;
  logger.error('Unhandled error', err, {
    requestId,
    method: c.req.method,
    path: c.req.path,
  });

  return c.json(
    { success: false, error: 'Internal Server Error' },
    500,
  );
};
