import { chmod, mkdir, mkdtemp, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createAudioCppEngine, type AudioCppOptions } from './audiocpp-engine.ts';
import { createFakeEngine } from './fake-engine.ts';
import { describeEngineContract } from './testing.ts';

let root: string;
let binary: string;
let modelsRoot: string;
let voicesRoot: string;
let argsLog: string;

/**
 * A stand-in for audiocpp_cli: records its arguments, then copies a WAV to --out. A line
 * containing FAIL exits with an error; NOFILE exits cleanly without writing anything.
 */
const script = (wav: string, log: string) => `#!${process.execPath}
const fs = require('node:fs');
const args = process.argv.slice(2);
fs.writeFileSync(${JSON.stringify(log)}, JSON.stringify(args));
const value = (flag) => args[args.indexOf(flag) + 1];
const text = value('--text');
if (text.includes('FAIL')) { process.stderr.write('model load failed'); process.exit(3); }
if (!text.includes('NOFILE')) fs.copyFileSync(${JSON.stringify(wav)}, value('--out'));
`;

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'audiocpp-test-'));
  modelsRoot = join(root, 'models');
  voicesRoot = join(root, 'voices');
  await mkdir(join(modelsRoot, 'kokoro'), { recursive: true });
  await mkdir(voicesRoot);
  await writeFile(join(voicesRoot, 'guide.wav'), 'clip one');
  const { audio } = await createFakeEngine().synthesize({
    text: 'hello there',
    locale: 'en',
    voice: { format: 'wav' },
    seed: 0,
  });
  const wav = join(root, 'fixture.wav');
  await writeFile(wav, audio);
  argsLog = join(root, 'args.json');
  binary = join(root, 'audiocpp_cli');
  await writeFile(binary, script(wav, argsLog));
  await chmod(binary, 0o755);
});
afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

const create = (options: Partial<AudioCppOptions> = {}) =>
  createAudioCppEngine({ binary, modelsRoot, voicesRoot, backend: 'cpu', ...options });

const builtIn = { family: 'kokoro_tts', model: 'kokoro', voiceId: 'af_heart' };
const cloned = { family: 'pocket_tts', model: 'kokoro', voiceRef: 'guide.wav' };

async function speak(text: string, settings: Record<string, unknown> = builtIn, seed = 0) {
  const engine = create();
  return engine.synthesize({ text, locale: 'en', voice: engine.parseSettings(settings), seed });
}
const lastArgs = async () => JSON.parse(await readFile(argsLog, 'utf8')) as string[];

describeEngineContract('audiocpp-cli', { create: () => create(), settings: builtIn });

describe('audiocpp-cli engine', () => {
  it('passes the documented flags as separate arguments', async () => {
    const result = await speak('Can you find something red?', builtIn, 2);
    expect(result.format).toBe('wav');
    const args = await lastArgs();
    const out = args[args.indexOf('--out') + 1] ?? '';
    expect(args).toEqual([
      '--task',
      'tts',
      '--family',
      'kokoro_tts',
      '--model',
      join(await realModels(), 'kokoro'),
      '--backend',
      'cpu',
      '--threads',
      '4',
      '--seed',
      '2',
      '--out-format',
      'pcm16',
      '--text',
      'Can you find something red?',
      '--out',
      out,
      '--voice-id',
      'af_heart',
    ]);
  });

  it('hands text over as data, never to a shell', async () => {
    const marker = join(root, 'pwned');
    const text = `Say $(touch ${marker}) and \`touch ${marker}\`; "quoted" & done`;
    await speak(text);
    const args = await lastArgs();
    expect(args[args.indexOf('--text') + 1]).toBe(text);
    await expect(stat(marker)).rejects.toThrow();
  });

  it('removes its temporary folder', async () => {
    await speak('Hello.');
    const args = await lastArgs();
    await expect(stat(dirname(args[args.indexOf('--out') + 1] ?? ''))).rejects.toThrow();
  });

  it('records the reference clip by hash, so a new clip at the same path is noticed', async () => {
    const engine = create();
    const first = engine.parseSettings(cloned);
    await writeFile(join(voicesRoot, 'guide.wav'), 'clip two');
    const second = engine.parseSettings(cloned);
    expect(first.voiceRefSha256).toMatch(/^[0-9a-f]{64}$/);
    expect(second.voiceRefSha256).not.toBe(first.voiceRefSha256);
    await expect(
      engine.synthesize({ text: 'Hello.', locale: 'en', voice: first, seed: 0 }),
    ).rejects.toThrow('clip changed');
    await engine.synthesize({ text: 'Hello.', locale: 'en', voice: second, seed: 0 });
    expect(await lastArgs()).toContain(join(await realVoices(), 'guide.wav'));
  });

  it('names a version from the binary and the backend', async () => {
    const cpu = await create().describe();
    const metal = await create({ backend: 'metal' }).describe();
    expect(cpu.version).toMatch(/^bin-[0-9a-f]{16}-cpu$/);
    expect(metal.version).toBe(cpu.version.replace(/cpu$/, 'metal'));
  });

  it('keeps models and clips inside their roots, links included', async () => {
    const engine = create();
    expect(() => engine.parseSettings({ ...builtIn, model: '../voices' })).toThrow();
    expect(() => engine.parseSettings({ ...cloned, voiceRef: '/etc/hosts' })).toThrow();
    await symlink(tmpdir(), join(modelsRoot, 'escape'));
    await expect(speak('Hello.', { ...builtIn, model: 'escape' })).rejects.toThrow(/outside/);
  });

  it('accepts only families with a licence that allows this use', () => {
    expect(() => create().parseSettings({ ...builtIn, family: 'f5_tts' })).toThrow();
    expect(() => create().parseSettings({ ...builtIn, family: 'omnivoice' })).toThrow();
  });

  it('refuses a built-in voice and a clip together', () => {
    expect(() => create().parseSettings({ ...cloned, voiceId: 'af_heart' })).toThrow(/not both/);
  });

  it('reports the program error output and a missing recording', async () => {
    await expect(speak('FAIL now')).rejects.toThrow('exited with 3: model load failed');
    await expect(speak('NOFILE please')).rejects.toThrow('without writing a recording');
  });

  it('refuses a line that could be read as an option', async () => {
    await expect(speak('--help')).rejects.toThrow('may not start with "-"');
  });

  it('says what is missing from the environment', async () => {
    await expect(create({ binary: undefined }).describe()).rejects.toThrow(
      'AUDIOCPP_CLI is not set',
    );
    await expect(create({ binary: 'audiocpp_cli' }).describe()).rejects.toThrow('absolute path');
    expect(() => create({ backend: 'gpu' })).toThrow('AUDIOCPP_BACKEND');
  });
});

async function realModels() {
  const { realpath } = await import('node:fs/promises');
  return realpath(modelsRoot);
}
async function realVoices() {
  const { realpath } = await import('node:fs/promises');
  return realpath(voicesRoot);
}
