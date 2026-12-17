import { createDirectoryContentProvider } from '@adventure-buddy/content-provider';
import { checkConnection, createDatabase, createPool } from '@adventure-buddy/database';
import { buildApp, loggerRedactPaths } from './app.ts';
import { ConfigError, loadConfig, type Config } from './config.ts';

const SHUTDOWN_TIMEOUT_MS = 10_000;

function readConfig(): Config {
  try {
    return loadConfig(process.env);
  } catch (error) {
    if (error instanceof ConfigError) {
      console.error(error.message);
      process.exit(1);
    }
    throw error;
  }
}

const config = readConfig();
const pool = createPool({
  connectionString: config.databaseUrl,
  applicationName: 'adventure-buddy-api',
});

const app = await buildApp({
  logger: { level: config.logLevel, redact: loggerRedactPaths },
  checkDatabase: () => checkConnection(pool),
  db: createDatabase(pool),
  content: createDirectoryContentProvider({ root: config.contentRoot }),
  webOrigins: config.webOrigins,
  secureCookies: config.secureCookies,
  trustProxy: config.trustProxy,
});
app.addHook('onClose', async () => {
  await pool.end();
});

let shuttingDown = false;
async function shutdown(signal: NodeJS.Signals): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  app.log.info({ signal }, 'shutting down');
  setTimeout(() => {
    app.log.error('graceful shutdown timed out');
    process.exit(1);
  }, SHUTDOWN_TIMEOUT_MS).unref();
  await app.close();
  process.exit(0);
}
process.once('SIGINT', (signal) => void shutdown(signal));
process.once('SIGTERM', (signal) => void shutdown(signal));

try {
  await app.listen({ host: config.host, port: config.port });
} catch (error) {
  app.log.error({ err: error }, 'failed to start');
  await pool.end();
  process.exit(1);
}
