/**
 * Validates content packs before publication (ADR 0006 §7).
 * Usage: pnpm content:validate [directory ...]   (default: examples/demo-content)
 * Each directory is either a pack (contains pack.json) or a folder of packs.
 */
import { simulatePack } from '@adventure-buddy/adventure-engine';
import { existsSync, readdirSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { readPackDirectory } from './directory-provider.ts';
import { ContentIntegrityError } from './provider.ts';

const repositoryRoot = resolve(import.meta.dirname, '../../..');
const targets = process.argv.slice(2);
const roots = targets.length > 0 ? targets : [join(repositoryRoot, 'examples/demo-content')];

function packDirectories(directory: string): string[] {
  if (existsSync(join(directory, 'pack.json'))) return [directory];
  return readdirSync(directory, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(join(directory, entry.name, 'pack.json')))
    .map((entry) => join(directory, entry.name));
}

let failed = 0;
let checked = 0;
for (const root of roots.map((path) => resolve(path))) {
  if (!existsSync(root)) {
    console.error(`Not found: ${root}`);
    failed += 1;
    continue;
  }
  for (const directory of packDirectories(root)) {
    checked += 1;
    const name = relative(process.cwd(), directory) || '.';
    try {
      const { pack, checksum } = await readPackDirectory(directory);
      const simulation = simulatePack(pack);
      console.log(
        `OK  ${name}  ${pack.contentKey}@${pack.version}  ` +
          `${String(Object.keys(pack.nodes).length)} nodes, ` +
          `${String(simulation.completions)} completed paths  sha256 ${checksum}`,
      );
    } catch (error) {
      failed += 1;
      console.error(`FAIL ${name}`);
      const detail = error instanceof ContentIntegrityError ? error.message : String(error);
      for (const line of detail.split('\n')) console.error(`  - ${line}`);
    }
  }
}

if (checked === 0 && failed === 0) {
  console.error('No packs found.');
  process.exitCode = 1;
} else if (failed > 0) {
  process.exitCode = 1;
}
