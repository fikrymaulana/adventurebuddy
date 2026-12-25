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

const settingsSchema = z.object({ secondsPerWord: z.number().min(0.1).max(2).optional() }).strict();

/**
 * A deterministic engine for tests and CI: silent mp3 whose length follows the word count, and
 * whose bytes differ per text, locale, voice and seed. Needs no binary and no network.
 */
export function createFakeEngine(): SpeechEngine {
  return {
    describe: () => Promise.resolve({ id: 'fake', version: '1', formats: ['mp3'] }),
    parseSettings: (raw) => settingsSchema.parse(raw),
    synthesize: (request, signal) => {
      if (signal?.aborted) return Promise.reject(signal.reason as Error);
      const { secondsPerWord = 0.4 } = settingsSchema.parse(request.voice);
      const words = request.text.split(/\s+/).filter(Boolean).length;
      const frames = Math.ceil((0.5 + words * secondsPerWord) / FRAME_SECONDS);
      const fingerprint = sha256Hex(
        JSON.stringify([request.text, request.locale, request.voice, request.seed]),
      );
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
