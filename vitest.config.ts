import { defineConfig } from 'vitest/config';
import { configureTestDatabase } from './tests/helpers/test-environment.js';
configureTestDatabase();
export default defineConfig({ test: { projects: [
  { test: { name: 'unit', include: ['tests/unit/**/*.test.ts'] } },
  { test: { name: 'integration', env:{TEACHER_USERNAME:'teacher',TEACHER_PASSWORD:'integration-fixture-password'}, include: ['tests/integration/**/*.test.ts'], testTimeout: 15000, hookTimeout: 15000 } }
] } });
