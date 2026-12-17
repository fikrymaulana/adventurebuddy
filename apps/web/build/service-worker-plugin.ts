import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import type { Plugin } from 'vite';

const ENTRY = 'src/sw/service-worker.ts';
export const SERVICE_WORKER_FILE = 'sw.js';

function publicFiles(directory: string, base = directory): string[] {
  return readdirSync(directory).flatMap((name) => {
    const path = join(directory, name);
    return statSync(path).isDirectory() ? publicFiles(path, base) : [relative(base, path)];
  });
}

/**
 * Builds the service worker (ADR 0008) as `/sw.js`, a classic script with a fixed name, and writes
 * this build's shell files into it: index.html, the hashed bundles and the public files. The
 * list is the cache allowlist; nothing else is ever cached. Build only: the dev server never
 * registers a service worker.
 */
export function serviceWorker(options: { root: string; publicDir: string }): Plugin {
  return {
    name: 'adventure-buddy-service-worker',
    apply: 'build',
    config: () => ({
      build: {
        rolldownOptions: {
          input: { index: join(options.root, 'index.html'), sw: join(options.root, ENTRY) },
          output: {
            entryFileNames: (chunk) =>
              chunk.name === 'sw' ? SERVICE_WORKER_FILE : 'assets/[name]-[hash].js',
          },
        },
      },
    }),
    generateBundle(_options, bundle) {
      const worker = Object.values(bundle).find(
        (item) => item.type === 'chunk' && item.fileName === SERVICE_WORKER_FILE,
      );
      if (worker?.type !== 'chunk') throw new Error('service worker chunk missing');
      if (worker.imports.length > 0) {
        throw new Error('the service worker must not share chunks with the app');
      }

      // index.html is emitted after this hook runs; it only references the hashed bundles, which
      // are hashed below, so the version still changes whenever the page does.
      const files = [
        ...new Set([
          'index.html',
          ...Object.keys(bundle).filter(
            (name) => name !== SERVICE_WORKER_FILE && !name.endsWith('.map'),
          ),
          ...publicFiles(options.publicDir),
        ]),
      ]
        .map((name) => `/${name.split('\\').join('/')}`)
        .sort();
      const hash = createHash('sha256');
      for (const name of files) {
        const item = bundle[name.slice(1)];
        hash.update(name);
        if (item?.type === 'chunk') hash.update(item.code);
        else if (item?.type === 'asset') hash.update(item.source);
        else if (name !== '/index.html') hash.update(readFileSync(join(options.publicDir, name)));
      }
      const manifest = { version: hash.digest('hex').slice(0, 16), files };
      if (!worker.code.includes('__SHELL_MANIFEST__')) {
        throw new Error('service worker has no __SHELL_MANIFEST__ placeholder');
      }
      worker.code = worker.code.replaceAll('__SHELL_MANIFEST__', JSON.stringify(manifest));
    },
  };
}
