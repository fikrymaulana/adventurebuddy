import { keySchema } from '@adventure-buddy/adventure-engine';
import { z } from 'zod';
import { canonicalJson, sha256Hex } from './canonical.ts';
import type { VoiceSettings } from './engine.ts';

export const REVIEW_STATES = ['generated', 'approved', 'auto-approved', 'rejected'] as const;
export type ReviewState = (typeof REVIEW_STATES)[number];

const sha256Schema = z.string().regex(/^[0-9a-f]{64}$/);

const entrySchema = z
  .object({
    /** Hash of everything that shapes the audio; a change means the line is generated again. */
    inputHash: sha256Schema,
    text: z.string().min(1).max(2000),
    /** What the engine was given, when the lexicon changed the text. */
    spoken: z.string().min(1).max(4000).optional(),
    locale: z.string().min(2).max(35),
    profile: keySchema,
    /** The voice track (ADR 0010 §4) that made the line; absent in lock files from before. */
    track: z
      .string()
      .regex(/^[0-9a-f]{16}$/)
      .optional(),
    engine: z.object({ id: z.string().min(1), version: z.string().min(1) }).strict(),
    postProcess: z.string().min(1),
    seed: z.number().int().min(0),
    licence: z.string().min(1).max(100).optional(),
    output: z.object({ sha256: sha256Schema, bytes: z.number().int().min(1) }).strict(),
    /** Automatic check results (ADR 0010 §4); absent when the checks were not run. */
    checks: z
      .object({
        durationSeconds: z.number().min(0),
        issues: z.array(z.string().min(1).max(300)).max(20),
      })
      .strict()
      .optional(),
    review: z
      .object({
        state: z.enum(REVIEW_STATES),
        at: z.iso.datetime().optional(),
        /** An auto-approved line drawn for a person to listen to; it does not block publishing. */
        spotCheck: z.literal('pending').optional(),
      })
      .strict(),
  })
  .strict();
export type LockEntry = z.infer<typeof entrySchema>;

/**
 * `narration.lock.json` (ADR 0010 §3): one entry per narrated node. Kept beside the packs, never
 * inside a published version; the pack schema stays as it is.
 */
export const narrationLockSchema = z
  .object({
    schemaVersion: z.literal(1),
    contentKey: keySchema,
    entries: z.record(keySchema, entrySchema),
  })
  .strict();
export type NarrationLock = z.infer<typeof narrationLockSchema>;

export const emptyLock = (contentKey: string): NarrationLock => ({
  schemaVersion: 1,
  contentKey,
  entries: {},
});

export function parseLock(json: unknown): NarrationLock {
  return narrationLockSchema.parse(json);
}

/** Stable output: sorted keys, two-space indent, trailing newline, so diffs stay small. */
export function serialiseLock(lock: NarrationLock): string {
  return `${JSON.stringify(JSON.parse(canonicalJson(lock)), null, 2)}\n`;
}

export function lineInputHash(input: {
  text: string;
  locale: string;
  engine: { id: string; version: string };
  settings: VoiceSettings;
  postProcess: string;
  seed: number;
}): string {
  return sha256Hex(canonicalJson(input));
}
