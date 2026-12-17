/**
 * Fails if text from any content pack appears in the built web app (ADR 0007 §7). Scenario
 * text reaches the browser only one step at a time, through the API.
 *
 *   node scripts/src/check-bundle.ts [dist-dir]   (default apps/web/dist)
 *
 * Packs are read from examples/demo-content and, when set, CONTENT_ROOT.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { findLeaks, packStrings } from './bundle-leaks.ts';

const repositoryRoot = resolve(import.meta.dirname, '../..');
const dist = resolve(process.argv[2] ?? join(repositoryRoot, 'apps/web/dist'));
const contentRoots = [join(repositoryRoot, 'examples/demo-content')];
if (process.env.CONTENT_ROOT) contentRoots.push(resolve(process.env.CONTENT_ROOT));

function files(directory: string): string[] {
  return readdirSync(directory).flatMap((name) => {
    const path = join(directory, name);
    return statSync(path).isDirectory() ? files(path) : [path];
  });
}

if (!existsSync(dist)) {
  console.error(`No build at ${dist}. Run pnpm build first.`);
  process.exit(1);
}

const strings = [
  ...new Set(
    contentRoots
      .filter((root) => existsSync(root))
      .flatMap(files)
      .filter((path) => path.endsWith('pack.json'))
      .flatMap((path) => packStrings(JSON.parse(readFileSync(path, 'utf8')))),
  ),
];
if (strings.length === 0) {
  console.error('No pack strings found to check against.');
  process.exit(1);
}

let leaks = 0;
for (const path of files(dist)) {
  for (const text of findLeaks(readFileSync(path, 'utf8'), strings)) {
    leaks += 1;
    // Name the file only: never print private text into CI logs.
    console.error(
      `Pack text found in ${relative(repositoryRoot, path)} (${String(text.length)} chars)`,
    );
  }
}
if (leaks > 0) process.exit(1);
console.log(
  `Bundle check passed: ${String(strings.length)} pack strings, none in ${relative(repositoryRoot, dist)}.`,
);
