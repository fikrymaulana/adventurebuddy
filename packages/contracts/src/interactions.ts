import { z } from 'zod';
import { ageBandSchema } from './children.ts';
import { adventureSettingSchema, supervisionLevelSchema } from './adventures.ts';
import { slugSchema } from './common.ts';

/*
 * What the browser receives for the current step of an adventure, and the commands it may send
 * back (ADR 0006). The DTO carries display text and media only: no node keys, transitions,
 * conditions, correct answers or unreached content.
 */

const textSchema = z.string().min(1).max(600);
const labelSchema = z.string().min(1).max(80);

/** A short-lived media URL resolved by the server for this step only. */
const mediaSchema = z.object({ url: z.string().min(1).max(2000) }).strict();
const imageSchema = mediaSchema.extend({ alt: textSchema }).strict();

const characterSchema = z
  .object({
    displayName: labelSchema,
    expression: slugSchema,
    portrait: imageSchema.optional(),
  })
  .strict();

const optionSchema = z
  .object({ key: slugSchema, label: labelSchema, image: imageSchema.optional() })
  .strict();

const base = {
  character: characterSchema.optional(),
  audio: mediaSchema.optional(),
  image: imageSchema.optional(),
};

export const PHYSICAL_INTENSITIES = ['calm', 'light', 'active'] as const;

/** Shown with every real-world task so a parent can see what is being asked. */
const safetySchema = z
  .object({
    ageBands: z.array(ageBandSchema).min(1),
    supervisionLevel: supervisionLevelSchema,
    setting: adventureSettingSchema,
    intensity: z.enum(PHYSICAL_INTENSITIES),
    materials: z.array(labelSchema).max(20),
    parentNote: textSchema,
    stopInstruction: textSchema,
    accessibilityAlternative: textSchema.optional(),
  })
  .strict();

export const interactionSchema = z.discriminatedUnion('type', [
  z
    .object({ type: z.literal('dialogue'), ...base, text: textSchema, continueLabel: labelSchema })
    .strict(),
  z
    .object({
      type: z.literal('choice'),
      ...base,
      prompt: textSchema,
      options: z.array(optionSchema).min(2).max(4),
    })
    .strict(),
  z
    .object({
      type: z.literal('physical_activity'),
      ...base,
      activityKey: slugSchema,
      instructions: textSchema,
      doneLabel: labelSchema,
      skipLabel: labelSchema,
      safety: safetySchema,
    })
    .strict(),
  z
    .object({
      type: z.literal('observation'),
      ...base,
      activityKey: slugSchema,
      prompt: textSchema,
      doneLabel: labelSchema,
      skipLabel: labelSchema,
      safety: safetySchema,
    })
    .strict(),
  z
    .object({
      type: z.literal('question'),
      ...base,
      prompt: textSchema,
      answers: z.array(optionSchema).min(2).max(4),
      /** Encouragement after an answer that was not the expected one. Never a score. */
      retryMessage: textSchema.optional(),
    })
    .strict(),
  z
    .object({
      type: z.literal('reward'),
      ...base,
      text: textSchema,
      continueLabel: labelSchema,
    })
    .strict(),
  z.object({ type: z.literal('completion'), ...base, text: textSchema }).strict(),
]);
export type Interaction = z.infer<typeof interactionSchema>;
export type InteractionType = Interaction['type'];
export const INTERACTION_TYPES = [
  'dialogue',
  'choice',
  'physical_activity',
  'observation',
  'question',
  'reward',
  'completion',
] as const satisfies readonly InteractionType[];

export const ADVENTURE_STATUSES = ['active', 'paused', 'completed', 'stopped'] as const;
export const adventureStatusSchema = z.enum(ADVENTURE_STATUSES);
export type AdventureStatus = z.infer<typeof adventureStatusSchema>;

/** The current step as returned to the browser. */
export const adventureStepSchema = z
  .object({ status: adventureStatusSchema, interaction: interactionSchema })
  .strict();
export type AdventureStep = z.infer<typeof adventureStepSchema>;

const commandVariants = {
  continue: {},
  choice_selected: { choiceKey: slugSchema },
  answer_selected: { answerKey: slugSchema },
  activity_completed: { activityKey: slugSchema },
  activity_skipped: { activityKey: slugSchema },
  observation_done: {},
  pause: {},
  resume: {},
  stop: {},
} as const;

function commandUnion<Extra extends z.ZodRawShape>(extra: Extra) {
  const variant = <Name extends keyof typeof commandVariants>(name: Name) =>
    z.object({ command: z.literal(name), ...commandVariants[name], ...extra }).strict();
  return z.discriminatedUnion('command', [
    variant('continue'),
    variant('choice_selected'),
    variant('answer_selected'),
    variant('activity_completed'),
    variant('activity_skipped'),
    variant('observation_done'),
    variant('pause'),
    variant('resume'),
    variant('stop'),
  ]);
}

/** Intent from the child's device. Keys are checked against the current step on the server. */
export const adventureCommandSchema = commandUnion({});
export type AdventureCommand = z.infer<typeof adventureCommandSchema>;

/**
 * Body of the session command endpoint (Phase 5), flat as in CONTENT-AND-ADVENTURE-ENGINE §6:
 * the command plus the expected session version and a retry key.
 */
export const sessionCommandRequestSchema = commandUnion({
  expectedSessionVersion: z.number().int().min(1),
  idempotencyKey: z.string().regex(/^[A-Za-z0-9_-]{16,64}$/),
});
export type SessionCommandRequest = z.infer<typeof sessionCommandRequestSchema>;
