import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';

// Deliberately narrow. This exists for one reason: rules-of-hooks. A conditional
// early return placed above a useMemo shipped a full-page crash (LogTimeline
// re-rendered with a different hook count the moment a task's log entries
// loaded), and nothing in the toolchain caught it. Style is left to the
// formatter; this config is a correctness net, not a linting programme.
export default tseslint.config(
  { ignores: ['dist/**', 'coverage/**', 'playwright-report/**', 'test-results/**', 'e2e-results/**'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',

      // Off: tsc already enforces these, and duplicating them here only produces
      // noise that trains people to ignore the output.
      '@typescript-eslint/no-unused-vars': 'off',
      '@typescript-eslint/no-explicit-any': 'off',
    },
  },
);
