import js from '@eslint/js'
import tseslint from 'typescript-eslint'
import reactHooks from 'eslint-plugin-react-hooks'
import next from '@next/eslint-plugin-next'

// Parse the existing TS/TSX application and enforce a conservative baseline.
// Apply the full recommended TypeScript rules to the new simulation boundary.
export default [
  { ignores: ['node_modules/**', '.next/**', 'backend/**', '.m1-mutation-*/**', '.auth-mutation-*/**', 'next-env.d.ts'] },
  { linterOptions: { reportUnusedDisableDirectives: false } },
  { ...js.configs.recommended, files: ['**/*.mjs'], languageOptions: {
    globals: { process: 'readonly', console: 'readonly', URL: 'readonly' },
  } },
  {
    files: ['**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks, '@next/next': next },
    languageOptions: { parser: tseslint.parser, parserOptions: { ecmaFeatures: { jsx: true } } },
    rules: {
      'no-debugger': 'error',
      'no-unreachable': 'error', 'no-unsafe-negation': 'error', 'valid-typeof': 'error',
    },
  },
  {
    files: ['lib/league/simulation*.ts', 'lib/league/drive.ts', 'lib/league/possession.ts', 'lib/auth-environment*.ts', 'lib/auth-factory*.ts'],
    plugins: { '@typescript-eslint': tseslint.plugin },
    rules: { ...tseslint.configs.recommended.at(-1).rules,
      'no-duplicate-imports': ['error', { allowSeparateTypeImports: true }],
    },
  },
]
