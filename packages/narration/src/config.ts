import { keySchema } from '@adventure-buddy/adventure-engine';
import { z } from 'zod';
import type { NarrationLocale } from './extract.ts';
import { lexiconSchema } from './lexicon.ts';

const LOCALES = ['en'] as const satisfies readonly NarrationLocale[];

const engineIdSchema = z
  .string()
  .max(40)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);

const voiceSchema = z
  .object({
    engine: engineIdSchema,
    /** Checked by the engine's adapter, not here. */
    settings: z.record(z.string(), z.unknown()).default({}),
    /** The model's licence, recorded with every line it produces (ADR 0010 §6). */
    licence: z.string().min(1).max(100).optional(),
    /** Pronunciations for this voice only; they win over the shared lexicon. */
    lexicon: lexiconSchema.optional(),
  })
  .strict();

/**
 * Private `narration.config.json` (ADR 0010 §2): voice profiles and which character uses which.
 * Packs never name an engine; swapping tools is an edit here followed by a regenerate.
 */
export const narrationConfigSchema = z
  .object({
    schemaVersion: z.literal(1),
    /** Used by nodes without a character, and by characters not listed below. */
    defaultProfile: keySchema,
    profiles: z.record(keySchema, z.partialRecord(z.enum(LOCALES), voiceSchema)),
    characters: z.record(keySchema, keySchema).default({}),
    /** Shared pronunciations per locale, for every voice. */
    lexicon: z.partialRecord(z.enum(LOCALES), lexiconSchema).default({}),
  })
  .strict()
  .superRefine((config, context) => {
    const known = (profile: string) => Object.hasOwn(config.profiles, profile);
    if (!known(config.defaultProfile)) {
      context.addIssue({
        code: 'custom',
        path: ['defaultProfile'],
        message: `unknown profile "${config.defaultProfile}"`,
      });
    }
    for (const [character, profile] of Object.entries(config.characters)) {
      if (!known(profile)) {
        context.addIssue({
          code: 'custom',
          path: ['characters', character],
          message: `unknown profile "${profile}"`,
        });
      }
    }
  });
export type NarrationConfig = z.infer<typeof narrationConfigSchema>;
export type VoiceConfig = z.infer<typeof voiceSchema>;

export interface ResolvedVoice extends VoiceConfig {
  profile: string;
}

export function resolveVoice(
  config: NarrationConfig,
  character: string | undefined,
  locale: NarrationLocale,
): ResolvedVoice {
  const profile =
    (character !== undefined && Object.hasOwn(config.characters, character)
      ? config.characters[character]
      : undefined) ?? config.defaultProfile;
  const voice = config.profiles[profile]?.[locale];
  if (!voice) throw new Error(`profile "${profile}" has no "${locale}" voice`);
  return { profile, ...voice };
}
