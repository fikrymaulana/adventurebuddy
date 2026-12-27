/**
 * Voice tracks and their trust (ADR 0010 §4).
 * Usage: pnpm narration:trust <trust-file>
 *        pnpm narration:trust <trust-file> --promote <track>
 *        pnpm narration:trust <trust-file> --demote <track> --reason "<why>"
 * Promoting asks the owner to type the track id on a terminal; it cannot be scripted.
 */
import { resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { parseArgs } from 'node:util';
import { runTrust, type TrustCommand } from './trust-command.ts';

const usage =
  'Usage: pnpm narration:trust <trust-file> [--promote <track> | --demote <track> --reason "<why>"]';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    promote: { type: 'string' },
    demote: { type: 'string' },
    reason: { type: 'string' },
    help: { type: 'boolean', short: 'h' },
  },
});

async function confirm(question: string, expected: string): Promise<boolean> {
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    console.error('Promoting needs the owner at a terminal.');
    return false;
  }
  const prompt = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return (await prompt.question(question)).trim() === expected;
  } finally {
    prompt.close();
  }
}

const [target, ...extra] = positionals;
if (values.help || target === undefined || extra.length > 0) {
  console.log(usage);
  process.exitCode = values.help ? 0 : 1;
} else if (values.promote !== undefined && values.demote !== undefined) {
  console.error('Use --promote or --demote, not both.');
  process.exitCode = 1;
} else if (values.demote !== undefined && !values.reason?.trim()) {
  console.error('--demote needs --reason.');
  process.exitCode = 1;
} else {
  let action: TrustCommand['action'] = { kind: 'list' };
  if (values.promote !== undefined) action = { kind: 'promote', track: values.promote };
  if (values.demote !== undefined) {
    action = { kind: 'demote', track: values.demote, reason: (values.reason ?? '').trim() };
  }
  const track = values.promote ?? '';
  try {
    await runTrust({
      trustPath: resolve(target),
      action,
      confirm: (question) => confirm(question, track),
      log: (line) => {
        console.log(line);
      },
    });
  } catch (error) {
    console.error(
      `narration:trust failed: ${error instanceof Error ? error.message : String(error)}`,
    );
    process.exitCode = 1;
  }
}
