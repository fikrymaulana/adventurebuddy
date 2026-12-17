import { defineConfig } from 'drizzle-kit';

// Used only by `drizzle-kit generate`, which compares the schema with the committed migrations.
// It needs no database connection. Migrations are applied by `src/migrate-cli.ts`.
export default defineConfig({
  dialect: 'postgresql',
  schema: './src/schema/index.ts',
  out: './migrations',
  strict: true,
  verbose: true,
});
