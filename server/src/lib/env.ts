import { config } from 'dotenv';
import { resolve } from 'node:path';

// Load .env from server directory
config({ path: resolve(import.meta.dirname, '../../.env') });

export interface EnvConfig {
  port: number;
  jwtSecret: string;
  openaiApiKey: string;
  anthropicApiKey: string;
  corsOrigin: string;
  dbPath: string;
}

export function loadEnv(): EnvConfig {
  const jwtSecret = process.env.JWT_SECRET;
  if (!jwtSecret || jwtSecret === 'change-this-to-a-random-secret') {
    throw new Error('JWT_SECRET must be set to a secure random value');
  }

  return {
    port: parseInt(process.env.PORT || '3000', 10),
    jwtSecret,
    openaiApiKey: process.env.OPENAI_API_KEY || '',
    anthropicApiKey: process.env.ANTHROPIC_API_KEY || '',
    corsOrigin: process.env.CORS_ORIGIN || 'http://localhost:5173',
    dbPath: process.env.DB_PATH || resolve(import.meta.dirname, '../../data/focus.db'),
  };
}
