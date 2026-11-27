import { defineConfig } from '@playwright/test';
import { configureTestDatabase } from './tests/helpers/test-environment.js';
configureTestDatabase();
// Only the isolated Playwright server and its test workers use this password.
process.env.TEACHER_PASSWORD='playwright-fixture-password';
process.env.TEACHER_USERNAME='teacher';
export default defineConfig({ testDir: './tests/e2e',globalTeardown:'./tests/helpers/e2e-teardown.ts', use: { baseURL: 'http://127.0.0.1:3100', headless: true, channel: process.env.PLAYWRIGHT_CHANNEL }, webServer: { command: 'node scripts/e2e-server.mjs', url: 'http://127.0.0.1:3100/api/health', env: { PORT: '3100',APP_ORIGIN:'http://127.0.0.1:3100' }, reuseExistingServer: false }, reporter: [['list']] });

