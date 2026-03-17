import { afterEach } from 'vitest';
import { closeDatabase } from '../electron/db';

afterEach(() => {
  try {
    closeDatabase();
  } catch {
    // DB may not have been initialized in this test
  }
});
