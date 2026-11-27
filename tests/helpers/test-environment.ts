import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';

// Share only the test database setting with workers and the isolated E2E server.
export function configureTestDatabase() {
  if (process.env.TEST_DATABASE_URL || !existsSync('.env')) return;
  const url = parseEnv(readFileSync('.env', 'utf8')).TEST_DATABASE_URL;
  if (url) process.env.TEST_DATABASE_URL = url;
}
