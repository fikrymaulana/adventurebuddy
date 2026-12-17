/**
 * Withdraws a published version (ADR 0006, ADR 0007 §5): no new sessions start on it, and open
 * sessions pinned to it end on their next request.
 *
 *   pnpm content:withdraw colour-hunt@1.0.0
 */
import { createDatabase, createPool, withdrawContentVersion } from '@adventure-buddy/database';
import { loadConfig } from '../config.ts';

const [target, ...extra] = process.argv.slice(2);
const [contentKey, version] = (target ?? '').split('@');
if (!contentKey || !version || extra.length > 0) {
  console.error('Usage: pnpm content:withdraw <contentKey>@<version>');
  process.exit(1);
}

const config = loadConfig(process.env);
const pool = createPool({
  connectionString: config.databaseUrl,
  applicationName: 'content-withdraw',
});
try {
  const withdrawn = await withdrawContentVersion(createDatabase(pool), { contentKey, version });
  if (withdrawn) {
    console.log(`Withdrew ${contentKey}@${version}`);
  } else {
    console.error(`Not published: ${contentKey}@${version}`);
    process.exitCode = 1;
  }
} finally {
  await pool.end();
}
