import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { secureHeaders } from 'hono/secure-headers';
import { serveStatic } from '@hono/node-server/serve-static';
import { errorHandler } from './middleware/error.js';
import { requestId } from './middleware/request-id.js';
import { apiLimiter } from './middleware/rate-limit.js';
import { logger } from './lib/logger.js';
import auth from './routes/auth.js';
import tasks from './routes/tasks.js';
import substeps from './routes/substeps.js';
import sessions from './routes/sessions.js';
import logEntries from './routes/log-entries.js';
import groups from './routes/groups.js';
import audio from './routes/audio.js';
import voiceCommand from './routes/voice-command.js';
import events from './routes/events.js';
import settings from './routes/settings.js';
import reports from './routes/reports.js';
import type { AppEnv } from './types.js';

export function createApp(corsOrigin: string): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  // Global middleware — CORS first so OPTIONS preflights don't consume rate limits
  app.use('*', requestId());
  app.use('*', secureHeaders());
  app.use(
    '*',
    cors({
      origin: corsOrigin,
      allowHeaders: ['Content-Type', 'Authorization'],
      allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      credentials: true,
      maxAge: 600,
    }),
  );
  app.use('*', apiLimiter());

  // Structured request logging
  app.use('*', async (c, next) => {
    const start = Date.now();
    await next();
    const duration = Date.now() - start;
    logger.info('request', {
      method: c.req.method,
      path: c.req.path,
      status: c.res.status,
      duration,
      requestId: c.get('requestId'),
    });
  });

  // Global error handler
  app.onError(errorHandler);
  app.notFound((c) => c.json({ success: false, error: `Not Found: ${c.req.path}` }, 404));

  // Health check
  app.get('/health', (c) => c.json({ status: 'ok', timestamp: Date.now() }));

  // Mount routes
  app.route('/auth', auth);
  app.route('/tasks', tasks);
  app.route('/', substeps);     // Mounts /tasks/:taskId/substeps and /substeps/:id
  app.route('/', logEntries);   // Mounts /tasks/:taskId/logs and /logs/:id
  app.route('/', sessions);     // Mounts /tasks/:taskId/sessions and /sessions/:id/end
  app.route('/groups', groups);
  app.route('/audio', audio);
  app.route('/voice', voiceCommand);
  app.route('/events', events);
  app.route('/settings', settings);
  app.route('/reports', reports);

  // In production, serve the web frontend as static files
  if (process.env.NODE_ENV === 'production') {
    app.use('/assets/*', serveStatic({ root: '../web/dist' }));
    app.get('*', serveStatic({ root: '../web/dist', path: 'index.html' }));
  }

  return app;
}
