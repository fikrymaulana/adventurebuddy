import { access, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { emptyLock, parseLock, type NarrationLock } from '../lock.ts';
import { emptyTrust, parseTrust, type TrustRegistry } from '../trust.ts';

export async function readJson(path: string, what: string): Promise<unknown> {
  let text: string;
  try {
    text = await readFile(path, 'utf8');
  } catch (error) {
    throw new Error(`cannot read the ${what} at ${path}`, { cause: error });
  }
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Error(`the ${what} at ${path} is not valid JSON`, { cause: error });
  }
}

export const exists = (path: string) =>
  access(path).then(
    () => true,
    () => false,
  );

/** `narration.config.json` beside the pack directory. */
export const defaultConfigPath = (packDirectory: string) =>
  join(dirname(packDirectory), 'narration.config.json');

/** `<contentKey>.narration.lock.json` beside the pack directory, never inside it. */
export const defaultLockPath = (packDirectory: string, contentKey: string) =>
  join(dirname(packDirectory), `${contentKey}.narration.lock.json`);

/** The lock file, or an empty one when there is none yet. */
export async function readLockFile(path: string, contentKey: string): Promise<NarrationLock> {
  return (await exists(path))
    ? parseLock(await readJson(path, 'narration lock file'))
    : emptyLock(contentKey);
}

/** `narration.trust.json` beside the pack directory, like the narration config. */
export const defaultTrustPath = (packDirectory: string) =>
  join(dirname(packDirectory), 'narration.trust.json');

/** The trust registry, or an empty one (every track supervised) when there is none yet. */
export async function readTrustFile(path: string): Promise<TrustRegistry> {
  return (await exists(path)) ? parseTrust(await readJson(path, 'trust registry')) : emptyTrust();
}
