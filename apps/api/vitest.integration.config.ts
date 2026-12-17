import { defineConfig } from 'vitest/config';
import { sourceConditions } from '../../vitest.shared.ts';

// Integration tests share one PostgreSQL database: run files one at a time.
export default defineConfig({
  resolve: { conditions: sourceConditions.node },
  ssr: { resolve: { conditions: sourceConditions.node } },
  test: {
    environment: 'node',
    include: ['test/**/*.int.test.ts'],
    globalSetup: ['test/integration-setup.ts'],
    fileParallelism: false,
  },
});
