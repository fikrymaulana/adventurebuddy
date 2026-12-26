import { z } from 'zod';
import { sha256Hex } from './canonical.ts';
import type { PostProcessor, SpeechEngine } from './engine.ts';
import { hasMediaSignature } from '@adventure-buddy/adventure-engine';

/**
 * MPEG-1 Layer III, 128 kbit/s, 44.1 kHz, mono, no CRC. A frame with all-zero side information
 * decodes as 1152 samples of silence, so the output is a real, playable mp3.
 */
const FRAME_HEADER = [0xff, 0xfb, 0x90, 0xc4] as const;
const FRAME_BYTES = 417;
const FRAME_SECONDS = 1152 / 44_100;

const settingsSchema = z
  .object({
    secondsPerWord: z.number().min(0.1).max(2).optional(),
    /** `mp3`: silent frames, for the passthrough path. `wav`: a tone, for ffmpeg and the checks. */
    format: z.enum(['mp3', 'wav']).optional(),
  })
  .strict();

/**
 * A deterministic engine for tests and CI: audio whose length follows the word count, and whose
 * bytes differ per text, locale, voice and seed. Needs no binary and no network.
 */
export function createFakeEngine(): SpeechEngine {
  return {
    describe: () => Promise.resolve({ id: 'fake', version: '1', formats: ['mp3', 'wav'] }),
    parseSettings: (raw) => settingsSchema.parse(raw),
    synthesize: (request, signal) => {
      if (signal?.aborted) return Promise.reject(signal.reason as Error);
      const { secondsPerWord = 0.4, format = 'mp3' } = settingsSchema.parse(request.voice);
      const words = request.text.split(/\s+/).filter(Boolean).length;
      const seconds = 0.5 + words * secondsPerWord;
      const fingerprint = sha256Hex(
        JSON.stringify([request.text, request.locale, request.voice, request.seed]),
      );
      if (format === 'wav') {
        return Promise.resolve({
          audio: toneWav(seconds, fingerprint),
          format: 'wav',
          sampleRate: WAV_RATE,
        });
      }
      const frames = Math.ceil(seconds / FRAME_SECONDS);
      return Promise.resolve({ audio: silentMp3(frames, fingerprint), format: 'mp3' });
    },
  };
}

/** An ID3v2.3 tag carrying the fingerprint in a PRIV frame, then silent frames. */
function silentMp3(frames: number, fingerprint: string): Uint8Array {
  const owner = Buffer.from('adventure-buddy-fake\0', 'latin1');
  const data = Buffer.concat([owner, Buffer.from(fingerprint, 'hex')]);
  const frame = Buffer.alloc(10 + data.length);
  frame.write('PRIV', 0, 'latin1');
  frame.writeUInt32BE(data.length, 4);
  data.copy(frame, 10);

  const tag = Buffer.alloc(10);
  tag.write('ID3', 0, 'latin1');
  tag[3] = 3;
  // Tag size is "synchsafe": 7 bits per byte.
  const size = frame.length;
  tag[6] = (size >> 21) & 0x7f;
  tag[7] = (size >> 14) & 0x7f;
  tag[8] = (size >> 7) & 0x7f;
  tag[9] = size & 0x7f;

  const audio = Buffer.alloc(frames * FRAME_BYTES);
  for (let index = 0; index < frames; index += 1) {
    audio.set(FRAME_HEADER, index * FRAME_BYTES);
  }
  return new Uint8Array(Buffer.concat([tag, frame, audio]));
}

const WAV_RATE = 16_000;

/**
 * 16-bit mono PCM: a soft tone with short fades, its pitch taken from the fingerprint, plus a
 * private chunk carrying the fingerprint, which WAV readers skip.
 */
function toneWav(seconds: number, fingerprint: string): Uint8Array {
  const count = Math.round(seconds * WAV_RATE);
  const frequency = 180 + (Number.parseInt(fingerprint.slice(0, 4), 16) % 220);
  const fade = Math.round(0.02 * WAV_RATE);
  const pcm = Buffer.alloc(count * 2);
  for (let index = 0; index < count; index += 1) {
    const envelope = Math.min(1, index / fade, (count - 1 - index) / fade);
    const value = 0.3 * envelope * Math.sin((2 * Math.PI * frequency * index) / WAV_RATE);
    pcm.writeInt16LE(Math.round(value * 32767), index * 2);
  }
  const extra = Buffer.from(fingerprint, 'hex');
  const header = Buffer.alloc(44);
  header.write('RIFF', 0, 'latin1');
  header.writeUInt32LE(36 + pcm.length + 8 + extra.length, 4);
  header.write('WAVE', 8, 'latin1');
  header.write('fmt ', 12, 'latin1');
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(WAV_RATE, 24);
  header.writeUInt32LE(WAV_RATE * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36, 'latin1');
  header.writeUInt32LE(pcm.length, 40);
  const chunk = Buffer.alloc(8);
  chunk.write('abfp', 0, 'latin1');
  chunk.writeUInt32LE(extra.length, 4);
  return new Uint8Array(Buffer.concat([header, pcm, chunk, extra]));
}

/** Accepts mp3 as it is. Engines that write WAV need the ffmpeg post-processor (ADR 0010 §3). */
export const mp3Passthrough: PostProcessor = {
  version: 'passthrough-1',
  toMp3: (result) => {
    if (result.format !== 'mp3' || !hasMediaSignature('mp3', result.audio)) {
      return Promise.reject(new Error(`expected mp3 audio, got ${result.format}`));
    }
    return Promise.resolve(result.audio);
  },
};
