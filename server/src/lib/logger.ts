export type LogLevel = 'info' | 'warn' | 'error' | 'debug';

interface LogEntry {
  level: LogLevel;
  message: string;
  timestamp: string;
  requestId?: string;
  userId?: string;
  error?: string;
  stack?: string;
  [key: string]: unknown;
}

function write(entry: LogEntry): void {
  const line = JSON.stringify(entry);
  if (entry.level === 'error') {
    process.stderr.write(line + '\n');
  } else {
    process.stdout.write(line + '\n');
  }
}

export const logger = {
  info(message: string, extra?: Record<string, unknown>): void {
    write({ level: 'info', message, timestamp: new Date().toISOString(), ...extra });
  },

  warn(message: string, extra?: Record<string, unknown>): void {
    write({ level: 'warn', message, timestamp: new Date().toISOString(), ...extra });
  },

  error(message: string, err?: unknown, extra?: Record<string, unknown>): void {
    const entry: LogEntry = {
      level: 'error',
      message,
      timestamp: new Date().toISOString(),
      ...extra,
    };
    if (err instanceof Error) {
      entry.error = err.message;
      entry.stack = err.stack;
    } else if (err !== undefined) {
      entry.error = String(err);
    }
    write(entry);
  },

  debug(message: string, extra?: Record<string, unknown>): void {
    if (process.env.NODE_ENV !== 'production') {
      write({ level: 'debug', message, timestamp: new Date().toISOString(), ...extra });
    }
  },
};
