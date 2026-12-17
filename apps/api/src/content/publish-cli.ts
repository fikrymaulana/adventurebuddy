/**
 * Publishes pack versions from the configured content source to the catalogue (ADR 0007 §5).
 *
 *   pnpm content:publish                    every pack in CONTENT_ROOT (directory source only)
 *   pnpm content:publish colour-hunt@1.0.0  named versions (any source)
 *
 * Each version is fully verified first, including every media file's hash. Run by the private
 * content pipeline with database credentials; there is no admin HTTP API.
 */
import { createDatabase, createPool, publishContentVersion } from '@adventure-buddy/database';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadConfig } from '../config.ts';
import { catalogueMetadata } from './catalogue-metadata.ts';
import { contentProviderFor } from './provider.ts';

const VERSION_PATTERN = /^[0-9]+\.[0-9]+\.[0-9]+$/;

/** `<key>/pack.json` (demo layout) and `<key>/<version>/pack.json` under a directory. */
function discover(root: string): { contentKey: string; version: string }[] {
  const found: { contentKey: string; version: string }[] = [];
  for (const key of readdirSync(root, { withFileTypes: true })) {
    if (!key.isDirectory()) continue;
    const flat = join(root, key.name, 'pack.json');
    if (existsSync(flat)) {
      const { version } = JSON.parse(readFileSync(flat, 'utf8')) as { version?: unknown };
      if (typeof version === 'string') found.push({ contentKey: key.name, version });
    }
    for (const version of readdirSync(join(root, key.name), { withFileTypes: true })) {
      if (
        version.isDirectory() &&
        VERSION_PATTERN.test(version.name) &&
        existsSync(join(root, key.name, version.name, 'pack.json'))
      ) {
        found.push({ contentKey: key.name, version: version.name });
      }
    }
  }
  return found;
}

function parseTarget(argument: string) {
  const [contentKey, version, ...rest] = argument.split('@');
  if (!contentKey || !version || rest.length > 0) {
    throw new Error(`Expected <contentKey>@<version>, got "${argument}"`);
  }
  return { contentKey, version };
}

const config = loadConfig(process.env);
const args = process.argv.slice(2);
if (args.length === 0 && config.content.source !== 'directory') {
  console.error('Name the versions to publish, e.g. pnpm content:publish colour-hunt@1.0.0');
  process.exit(1);
}
const targets =
  args.length > 0
    ? args.map(parseTarget)
    : config.content.source === 'directory'
      ? discover(config.content.root)
      : [];

const content = contentProviderFor(config.content);
const pool = createPool({
  connectionString: config.databaseUrl,
  applicationName: 'content-publish',
});
const db = createDatabase(pool);
try {
  for (const { contentKey, version } of targets) {
    const verified = await content.inspectPack(contentKey, version);
    if (!verified) {
      console.error(`Not found: ${contentKey}@${version}`);
      process.exitCode = 1;
      continue;
    }
    const { adventureId } = await publishContentVersion(db, {
      contentKey,
      version,
      checksum: verified.checksum,
      createdBy: 'content-publish-cli',
      catalogue: catalogueMetadata(verified.pack),
    });
    console.log(`Published ${contentKey}@${version} as adventure ${adventureId}`);
  }
  if (targets.length === 0) console.log('No packs found.');
} finally {
  await pool.end();
}
