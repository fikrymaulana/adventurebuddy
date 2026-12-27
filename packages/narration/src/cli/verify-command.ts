import { readPackDirectory } from '@adventure-buddy/content-provider';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { NarrationLocale } from '../extract.ts';
import { approvalProblems } from '../review.ts';
import { defaultLockPath, defaultTrustPath, exists, readLockFile, readTrustFile } from './files.ts';

export interface VerifyResult {
  directory: string;
  contentKey?: string;
  problems: string[];
}

/** A pack directory, or each pack directory directly inside a folder. */
export function packDirectories(directory: string): string[] {
  if (existsSync(join(directory, 'pack.json'))) return [directory];
  return readdirSync(directory, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(join(directory, entry.name, 'pack.json')))
    .map((entry) => join(directory, entry.name));
}

/**
 * `narration:verify`: the pack is valid and every narrated node carries the recording a person
 * approved, or one auto-approved by a voice track trusted now (ADR 0010 §4). Run it before
 * publishing a narrated pack.
 */
export async function verifyNarration(
  directory: string,
  locale: NarrationLocale,
  lockPath?: string,
  trustPath?: string,
): Promise<VerifyResult> {
  try {
    const { pack } = await readPackDirectory(directory);
    const path = lockPath ?? defaultLockPath(directory, pack.contentKey);
    if (!(await exists(path))) {
      return { directory, contentKey: pack.contentKey, problems: [`no lock file at ${path}`] };
    }
    const lock = await readLockFile(path, pack.contentKey);
    const trust = await readTrustFile(trustPath ?? defaultTrustPath(directory));
    return {
      directory,
      contentKey: pack.contentKey,
      problems: approvalProblems(pack, lock, locale, trust),
    };
  } catch (error) {
    return { directory, problems: [error instanceof Error ? error.message : String(error)] };
  }
}
