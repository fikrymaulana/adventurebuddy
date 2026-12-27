/**
 * Checks that packs are ready to publish with narration (ADR 0010 §4).
 * Usage: pnpm narration:verify <directory ...> [--lock <file>] [--trust <file>]
 * Each directory is a pack or a folder of packs. --lock needs exactly one pack.
 */
import { relative, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { packDirectories, verifyNarration } from './verify-command.ts';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    lock: { type: 'string' },
    trust: { type: 'string' },
    help: { type: 'boolean', short: 'h' },
  },
});

const directories = positionals.flatMap((path) => packDirectories(resolve(path)));
if (values.help || positionals.length === 0) {
  console.log('Usage: pnpm narration:verify <directory ...> [--lock <file>] [--trust <file>]');
  process.exitCode = values.help ? 0 : 1;
} else if (directories.length === 0) {
  console.error('No packs found.');
  process.exitCode = 1;
} else if (values.lock && directories.length > 1) {
  console.error('--lock needs exactly one pack.');
  process.exitCode = 1;
} else {
  for (const directory of directories) {
    const result = await verifyNarration(
      directory,
      'en',
      values.lock ? resolve(values.lock) : undefined,
      values.trust ? resolve(values.trust) : undefined,
    );
    const shown = relative(process.cwd(), directory);
    const name = shown === '' ? '.' : shown.startsWith('..') ? directory : shown;
    if (result.problems.length === 0) {
      console.log(
        `OK   ${name}  every narrated line is approved or auto-approved by a trusted track`,
      );
      continue;
    }
    process.exitCode = 1;
    console.error(`FAIL ${name}`);
    for (const problem of result.problems) console.error(`  - ${problem}`);
  }
}
