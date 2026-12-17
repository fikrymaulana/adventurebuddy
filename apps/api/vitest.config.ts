import { defineConfig } from 'vitest/config';
import { sourceConditions } from '../../vitest.shared.ts';

export default defineConfig({
  resolve: { conditions: sourceConditions.node },
  ssr: { resolve: { conditions: sourceConditions.node } },
  test: { environment: 'node' },
});
