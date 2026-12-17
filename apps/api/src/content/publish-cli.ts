/**
 * Publishes validated content packs to the catalogue of the configured database.
 * Usage: pnpm content:publish [pack-directory ...]   (default: every pack in CONTENT_ROOT)
 *
 * For local development and the public demo. Production publishing (editorial and safety
 * approval, private storage) is a separate pipeline (ADR 0006).
 */
import { readPackDirectory } from '@adventure-buddy/content-provider';
import { createDatabase, createPool, publishContentVersion } from '@adventure-buddy/database';
import { existsSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { loadConfig } from '../config.ts';
import { catalogueMetadata } from './catalogue-metadata.ts';

const config = loadConfig(process.env);
const targets = process.argv.slice(2).map((path) => resolve(path));
const directories =
  targets.length > 0
    ? targets
    : readdirSync(config.contentRoot, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => join(config.contentRoot, entry.name))
        .filter((directory) => existsSync(join(directory, 'pack.json')));

const pool = createPool({
  connectionString: config.databaseUrl,
  applicationName: 'content-publish',
});
const db = createDatabase(pool);
try {
  for (const directory of directories) {
    const { pack, checksum } = await readPackDirectory(directory);
    const { adventureId } = await publishContentVersion(db, {
      contentKey: pack.contentKey,
      version: pack.version,
      checksum,
      createdBy: 'content-publish-cli',
      catalogue: catalogueMetadata(pack),
    });
    console.log(`Published ${pack.contentKey}@${pack.version} as adventure ${adventureId}`);
  }
  if (directories.length === 0) console.log(`No packs found in ${config.contentRoot}`);
} finally {
  await pool.end();
}
