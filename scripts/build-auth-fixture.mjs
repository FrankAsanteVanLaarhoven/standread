import { spawnSync } from 'node:child_process'
import { localProcessEnv } from './auth-test-fixture.mjs'

// Compilation fixtures only: reserved test domains, no reachable DB, no hosted secret.
const result = spawnSync('pnpm', ['exec', 'next', 'build', ...(process.argv.includes('--webpack') ? ['--webpack'] : [])], {
  stdio: 'inherit',
  env: localProcessEnv({
    VERCEL_ENV: 'preview', VERCEL_URL: 'preview.example.test',
    VERCEL_PROJECT_PRODUCTION_URL: 'production.example.test',
    PREVIEW_BETTER_AUTH_SECRET: 'preview-only-public-ci-fixture-never-deploy',
    PREVIEW_DATABASE_URL: 'postgresql://preview_fixture:fixture_password@preview-db.example.test/pr1',
  }),
})
process.exitCode = result.status ?? 1
