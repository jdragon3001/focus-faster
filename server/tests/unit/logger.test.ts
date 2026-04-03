import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// We need to control process.env.NODE_ENV before importing the logger so that
// the debug-suppression branch is tested in isolation.  We re-import the logger
// for each relevant describe block.

describe('logger (non-production)', () => {
  let stdoutSpy: ReturnType<typeof vi.spyOn>;
  let stderrSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(async () => {
    // Ensure we are NOT in production mode for these tests
    process.env.NODE_ENV = 'test';
    stdoutSpy = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    stderrSpy = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  // Lazy-import so we pick up the spies; the module is already cached but
  // write() is called at runtime so the spy intercepts correctly.
  async function getLogger() {
    const { logger } = await import('../../src/lib/logger.js');
    return logger;
  }

  it('logger.info writes JSON to stdout with level=info', async () => {
    const logger = await getLogger();
    logger.info('hello world');

    expect(stdoutSpy).toHaveBeenCalledOnce();
    const written = stdoutSpy.mock.calls[0][0] as string;
    const parsed = JSON.parse(written.trim());
    expect(parsed.level).toBe('info');
    expect(parsed.message).toBe('hello world');
    expect(typeof parsed.timestamp).toBe('string');
  });

  it('logger.info includes extra fields', async () => {
    const logger = await getLogger();
    logger.info('with extra', { requestId: 'req-123', userId: 'u-1' });

    const written = stdoutSpy.mock.calls[0][0] as string;
    const parsed = JSON.parse(written.trim());
    expect(parsed.requestId).toBe('req-123');
    expect(parsed.userId).toBe('u-1');
  });

  it('logger.info does NOT write to stderr', async () => {
    const logger = await getLogger();
    logger.info('info message');
    expect(stderrSpy).not.toHaveBeenCalled();
  });

  it('logger.warn writes JSON to stdout with level=warn', async () => {
    const logger = await getLogger();
    logger.warn('something iffy');

    const written = stdoutSpy.mock.calls[0][0] as string;
    const parsed = JSON.parse(written.trim());
    expect(parsed.level).toBe('warn');
    expect(parsed.message).toBe('something iffy');
  });

  it('logger.error writes JSON to stderr (not stdout)', async () => {
    const logger = await getLogger();
    logger.error('boom');

    expect(stderrSpy).toHaveBeenCalledOnce();
    expect(stdoutSpy).not.toHaveBeenCalled();

    const written = stderrSpy.mock.calls[0][0] as string;
    const parsed = JSON.parse(written.trim());
    expect(parsed.level).toBe('error');
    expect(parsed.message).toBe('boom');
  });

  it('logger.error extracts message and stack from Error objects', async () => {
    const logger = await getLogger();
    const err = new Error('something broke');
    logger.error('caught error', err);

    const written = stderrSpy.mock.calls[0][0] as string;
    const parsed = JSON.parse(written.trim());
    expect(parsed.error).toBe('something broke');
    expect(typeof parsed.stack).toBe('string');
    expect(parsed.stack).toContain('Error: something broke');
  });

  it('logger.error handles non-Error values by stringifying them', async () => {
    const logger = await getLogger();
    logger.error('failed with string', 'a plain string error');

    const written = stderrSpy.mock.calls[0][0] as string;
    const parsed = JSON.parse(written.trim());
    expect(parsed.error).toBe('a plain string error');
    expect(parsed.stack).toBeUndefined();
  });

  it('logger.error handles numeric non-Error values', async () => {
    const logger = await getLogger();
    logger.error('numeric error', 42);

    const written = stderrSpy.mock.calls[0][0] as string;
    const parsed = JSON.parse(written.trim());
    expect(parsed.error).toBe('42');
  });

  it('logger.error with no err argument omits error and stack fields', async () => {
    const logger = await getLogger();
    logger.error('bare error message');

    const written = stderrSpy.mock.calls[0][0] as string;
    const parsed = JSON.parse(written.trim());
    expect(parsed.error).toBeUndefined();
    expect(parsed.stack).toBeUndefined();
  });

  it('logger.debug writes to stdout in non-production mode', async () => {
    process.env.NODE_ENV = 'test'; // explicitly not 'production'
    const logger = await getLogger();
    logger.debug('debug info');

    expect(stdoutSpy).toHaveBeenCalledOnce();
    const written = stdoutSpy.mock.calls[0][0] as string;
    const parsed = JSON.parse(written.trim());
    expect(parsed.level).toBe('debug');
    expect(parsed.message).toBe('debug info');
  });

  it('logger.debug is suppressed in production mode', async () => {
    process.env.NODE_ENV = 'production';
    const logger = await getLogger();
    logger.debug('should be silenced');
    expect(stdoutSpy).not.toHaveBeenCalled();
    // Restore
    process.env.NODE_ENV = 'test';
  });

  it('logger output lines end with a newline', async () => {
    const logger = await getLogger();
    logger.info('line ending check');
    const written = stdoutSpy.mock.calls[0][0] as string;
    expect(written.endsWith('\n')).toBe(true);
  });

  it('logger.info timestamp is a valid ISO string', async () => {
    const logger = await getLogger();
    logger.info('timestamp test');
    const written = stdoutSpy.mock.calls[0][0] as string;
    const parsed = JSON.parse(written.trim());
    expect(() => new Date(parsed.timestamp)).not.toThrow();
    expect(isNaN(new Date(parsed.timestamp).getTime())).toBe(false);
  });
});
