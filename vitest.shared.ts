import { defaultClientConditions, defaultServerConditions } from 'vite';

/** Resolve workspace packages to their TypeScript source during tests. */
const sourceCondition = '@adventure-buddy/source';

export const sourceConditions = {
  client: [sourceCondition, ...defaultClientConditions],
  server: [sourceCondition, ...defaultServerConditions],
  /**
   * For server-only packages: resolve dependencies as Node does. Some (the AWS SDK) list a
   * bundler-only `module` build before their `node` build, which Node itself cannot load.
   */
  node: [sourceCondition, ...defaultServerConditions.filter((condition) => condition !== 'module')],
};

/**
 * Integration tests need a real PostgreSQL database. Loads the repository `.env` when present
 * (existing environment variables win) and fails loudly instead of silently skipping.
 */
export function requireTestDatabaseUrl(): string {
  try {
    process.loadEnvFile(new URL('./.env', import.meta.url));
  } catch {
    // No .env file: rely on the environment (e.g. CI).
  }
  const url = process.env.TEST_DATABASE_URL;
  if (!url) {
    throw new Error(
      'TEST_DATABASE_URL is not set. Copy .env.example to .env and run `pnpm db:up` first.',
    );
  }
  // Integration tests may write or truncate data: refuse anything that is not a test database.
  const databaseName = new URL(url).pathname.replace(/^\//, '');
  if (!databaseName.endsWith('_test')) {
    throw new Error('TEST_DATABASE_URL must point to a database whose name ends with "_test".');
  }
  return url;
}
