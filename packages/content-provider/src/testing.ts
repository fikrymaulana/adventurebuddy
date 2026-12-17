/**
 * Test fixtures: the public demo pack with small generated media, written in the versioned
 * layout (ADR 0007). Generic placeholder data only. Not for production use.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const DEMO_PACK = new URL('../../../examples/demo-content/colour-hunt/pack.json', import.meta.url);

/** A 1×1 PNG. */
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);
/** An ID3 header followed by silence-sized padding; enough to test byte ranges. */
const MP3 = Buffer.concat([
  Buffer.from('ID3\u0004\u0000\u0000\u0000\u0000\u0000\u0000', 'latin1'),
  Buffer.alloc(4096, 0x55),
]);

const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

function asset(bytes: Buffer, extension: 'png' | 'mp3', salt: string) {
  // Distinct files for distinct assets, so scoping tests can tell them apart.
  const content = Buffer.concat([bytes, Buffer.from(salt)]);
  const hash = sha256(content);
  return { content, hash, path: `media/${hash.slice(0, 32)}.${extension}` };
}

export interface MediaPackFixture {
  /** SHA-256 of the written pack.json. */
  checksum: string;
  /** Directory holding pack.json and media/. */
  directory: string;
  /** Media paths: shown at the first step (image, audio) and only at the last step (star). */
  media: { welcomeImage: string; welcomeAudio: string; finishImage: string };
  /** Raw bytes of each media file, by path. */
  bytes: Record<string, Buffer>;
}

/**
 * Writes the demo pack, with an image and audio on the welcome step and an image on the final
 * step, to `<root>/colour-hunt/<version>/`.
 */
export function writeMediaPack(
  root: string,
  options: { version?: string; welcomeText?: string } = {},
): MediaPackFixture {
  const version = options.version ?? '1.0.0';
  const pack = JSON.parse(readFileSync(DEMO_PACK, 'utf8')) as {
    version: string;
    strings: { en: Record<string, string> };
    assets: Record<string, unknown>;
    nodes: Record<string, Record<string, unknown>>;
  };
  pack.version = version;
  if (options.welcomeText) pack.strings.en['welcome.text'] = options.welcomeText;

  const welcomeImage = asset(PNG, 'png', 'welcome');
  const welcomeAudio = asset(MP3, 'mp3', 'welcome');
  const finishImage = asset(PNG, 'png', 'finish');
  pack.strings.en['media.guide-alt'] = 'A friendly guide waving hello.';
  pack.strings.en['media.star-alt'] = 'A big yellow star.';
  const entry = (file: ReturnType<typeof asset>, kind: 'image' | 'audio', altKey?: string) => ({
    kind,
    path: file.path,
    sha256: file.hash,
    bytes: file.content.length,
    ...(altKey ? { altKey } : {}),
  });
  pack.assets = {
    'guide-wave': entry(welcomeImage, 'image', 'media.guide-alt'),
    'welcome-chime': entry(welcomeAudio, 'audio'),
    'finish-star': entry(finishImage, 'image', 'media.star-alt'),
  };
  const welcome = pack.nodes.welcome;
  const finish = pack.nodes.finish;
  if (!welcome || !finish) throw new Error('demo pack changed shape');
  welcome.image = 'guide-wave';
  welcome.audio = 'welcome-chime';
  finish.image = 'finish-star';

  const directory = join(root, 'colour-hunt', version);
  mkdirSync(join(directory, 'media'), { recursive: true });
  const json = `${JSON.stringify(pack, null, 2)}\n`;
  writeFileSync(join(directory, 'pack.json'), json);
  const bytes: Record<string, Buffer> = {};
  for (const file of [welcomeImage, welcomeAudio, finishImage]) {
    writeFileSync(join(directory, file.path), file.content);
    bytes[file.path] = file.content;
  }
  return {
    checksum: sha256(Buffer.from(json)),
    directory,
    media: {
      welcomeImage: welcomeImage.path,
      welcomeAudio: welcomeAudio.path,
      finishImage: finishImage.path,
    },
    bytes,
  };
}
