import { serve } from '@hono/node-server';
import { loadEnv } from './lib/env.js';
import { initDatabase, closeDatabase } from './db/connection.js';
import { setJwtSecret } from './lib/config.js';
import { setAnthropicKey } from './services/claude.js';
import { setOpenAIKey } from './services/whisper.js';
import { cleanupExpiredTokens } from './services/auth.js';
import { startSessionSweeper, stopSessionSweeper } from './services/session-sweeper.js';
import { logger } from './lib/logger.js';
import { createApp } from './app.js';

// Load environment
const env = loadEnv();

// Initialize database
initDatabase(env.dbPath);

// Configure services
setJwtSecret(env.jwtSecret);

if (env.openaiApiKey) {
  setOpenAIKey(env.openaiApiKey);
}
if (env.anthropicApiKey) {
  setAnthropicKey(env.anthropicApiKey);
}

// Create and start server
const app = createApp(env.corsOrigin);

const server = serve(
  { fetch: app.fetch, port: env.port },
  (info) => {
    logger.info('Server started', {
      port: info.port,
      database: env.dbPath,
      corsOrigin: env.corsOrigin,
      openaiKey: env.openaiApiKey ? 'configured' : 'NOT SET',
      anthropicKey: env.anthropicApiKey ? 'configured' : 'NOT SET',
    });
  },
);

// Cleanup expired refresh tokens every 24 hours
const tokenCleanupInterval = setInterval(() => {
  const deleted = cleanupExpiredTokens();
  if (deleted > 0) {
    logger.info('Token cleanup completed', { deleted });
  }
}, 24 * 60 * 60 * 1000);

// Presence-based session sweeper — closes sessions whose heartbeats have gone stale.
startSessionSweeper();

// Graceful shutdown
function shutdown() {
  logger.info('Shutting down');
  clearInterval(tokenCleanupInterval);
  stopSessionSweeper();
  closeDatabase();
  server.close();
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
