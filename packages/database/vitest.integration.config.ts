import { defineConfig } from 'vitest/config';
import { sourceConditions } from '../../vitest.shared.ts';

// Integration tests share one PostgreSQL database: run files one at a time.
export default defineConfig({
  resolve: { conditions: sourceConditions.client },
  ssr: { resolve: { conditions: sourceConditions.server } },
  test: {
    environment: 'node',
    include: ['src/**/*.int.test.ts', 'test/**/*.int.test.ts'],
    globalSetup: ['test/global-setup.ts'],
    fileParallelism: false,
  },
});
