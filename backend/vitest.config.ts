import { defineConfig } from 'vitest/config';
export default defineConfig({ test: { environment: 'node', include: ['test/**/*.test.ts'], testTimeout: 15000, fileParallelism: false, sequence: { concurrent: false } } });
