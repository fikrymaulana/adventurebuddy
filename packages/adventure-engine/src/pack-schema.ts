/**
 * The runtime content pack format (ADR 0006). Server-only: the browser never receives a pack,
 * only the current interaction. Every object is strict, so unknown fields (for example a
 * `script`) make a pack invalid. Content is data; nothing in a pack is ever executed.
 */
import {
  ADVENTURE_SETTINGS,
  AGE_BANDS,
  PHYSICAL_INTENSITIES,
  SUPERVISION_LEVELS,
} from '@adventure-buddy/contracts';
import { z } from 'zod';
import { MEDIA_PATH_PATTERN, MEDIA_TYPES, mediaExtension } from './media-types.ts';

export const PACK_SCHEMA_VERSION = 1;
export const MAX_NODES = 200;
export const MAX_CONDITION_DEPTH = 3;
export const MAX_QUESTION_ATTEMPTS = 3;

/** Lower-case key for nodes, options, activities, characters, assets and variables. */
export const keySchema = z
  .string()
  .max(64)
  .regex(/^[a-z0-9]+(?:[-_][a-z0-9]+)*$/);
/** String table keys may use dots for grouping, e.g. `welcome.text`. */
export const stringKeySchema = z
  .string()
  .max(96)
  .regex(/^[a-z0-9]+(?:[-_.][a-z0-9]+)*$/);
const localeSchema = z.enum(['en']);

/**
 * Hazards an activity may involve. Deliberately limited to minor, household risks: roads, water,
 * tools, heights, hazardous substances and strangers cannot be expressed, so cannot be published.
 */
export const HAZARDS = [
  'tripping',
  'small_parts',
  'bumping_into_things',
  'messy_materials',
] as const;

const safetySchema = z
  .object({
    ageBands: z.array(z.enum(AGE_BANDS)).min(1),
    supervisionLevel: z.enum(SUPERVISION_LEVELS),
    setting: z.enum(ADVENTURE_SETTINGS),
    intensity: z.enum(PHYSICAL_INTENSITIES),
    materialKeys: z.array(stringKeySchema).max(20),
    hazards: z.array(z.enum(HAZARDS)).max(HAZARDS.length),
    parentNoteKey: stringKeySchema,
    stopInstructionKey: stringKeySchema,
    accessibilityKey: stringKeySchema.optional(),
  })
  .strict();
export type Safety = z.infer<typeof safetySchema>;

export type Condition =
  | { choiceEquals: { node: string; choice: string } }
  | { activityCompleted: string }
  | { variableEquals: { name: string; value: string } }
  | { attemptsAtLeast: { node: string; count: number } }
  | { flagSet: string }
  | { all: Condition[] }
  | { any: Condition[] }
  | { not: Condition };

export const conditionSchema: z.ZodType<Condition> = z.lazy(() =>
  z.union([
    z.object({ choiceEquals: z.object({ node: keySchema, choice: keySchema }).strict() }).strict(),
    z.object({ activityCompleted: keySchema }).strict(),
    z.object({ variableEquals: z.object({ name: keySchema, value: keySchema }).strict() }).strict(),
    z
      .object({
        attemptsAtLeast: z
          .object({ node: keySchema, count: z.number().int().min(1).max(MAX_QUESTION_ATTEMPTS) })
          .strict(),
      })
      .strict(),
    z.object({ flagSet: keySchema }).strict(),
    z.object({ all: z.array(conditionSchema).min(1).max(5) }).strict(),
    z.object({ any: z.array(conditionSchema).min(1).max(5) }).strict(),
    z.object({ not: conditionSchema }).strict(),
  ]),
);

/** Either a plain next node, or guarded branches checked in order with a fallback. */
export const transitionSchema = z.union([
  keySchema,
  z
    .object({
      branches: z
        .array(z.object({ when: conditionSchema, to: keySchema }).strict())
        .min(1)
        .max(5),
      otherwise: keySchema,
    })
    .strict(),
]);
export type Transition = z.infer<typeof transitionSchema>;

const effectSchema = z.union([
  z.object({ setVariable: z.object({ name: keySchema, value: keySchema }).strict() }).strict(),
  z.object({ setFlag: keySchema }).strict(),
]);
export type Effect = z.infer<typeof effectSchema>;

const nodeBase = {
  character: z.object({ key: keySchema, expression: keySchema }).strict().optional(),
  audio: keySchema.optional(),
  image: keySchema.optional(),
  onEnter: z.array(effectSchema).max(5).optional(),
};

const optionSchema = z
  .object({ key: keySchema, labelKey: stringKeySchema, image: keySchema.optional() })
  .strict();

const activityFields = {
  activityKey: keySchema,
  doneLabelKey: stringKeySchema,
  skipLabelKey: stringKeySchema,
  safety: safetySchema,
  next: transitionSchema,
  /** Where skipping leads. Every real-world task must be skippable. */
  skipTo: keySchema,
};

export const nodeSchema = z.discriminatedUnion('type', [
  z
    .object({
      type: z.literal('dialogue'),
      ...nodeBase,
      textKey: stringKeySchema,
      continueLabelKey: stringKeySchema,
      next: transitionSchema,
    })
    .strict(),
  z
    .object({
      type: z.literal('choice'),
      ...nodeBase,
      promptKey: stringKeySchema,
      options: z
        .array(optionSchema.extend({ next: transitionSchema }).strict())
        .min(2)
        .max(4),
    })
    .strict(),
  z
    .object({
      type: z.literal('physical_activity'),
      ...nodeBase,
      instructionKey: stringKeySchema,
      ...activityFields,
    })
    .strict(),
  z
    .object({
      type: z.literal('observation'),
      ...nodeBase,
      promptKey: stringKeySchema,
      ...activityFields,
    })
    .strict(),
  z
    .object({
      type: z.literal('question'),
      ...nodeBase,
      promptKey: stringKeySchema,
      answers: z
        .array(optionSchema.extend({ correct: z.boolean() }).strict())
        .min(2)
        .max(4),
      /** After this many answers the adventure moves on regardless: no punitive scoring. */
      maxAttempts: z.number().int().min(1).max(MAX_QUESTION_ATTEMPTS),
      retryKey: stringKeySchema,
      next: transitionSchema,
    })
    .strict(),
  z
    .object({
      type: z.literal('reward'),
      ...nodeBase,
      textKey: stringKeySchema,
      continueLabelKey: stringKeySchema,
      /** Opaque reward identifier recorded on completion. Decided here, never by the client. */
      rewardKey: keySchema,
      next: transitionSchema,
    })
    .strict(),
  z.object({ type: z.literal('completion'), ...nodeBase, textKey: stringKeySchema }).strict(),
]);
export type PackNode = z.infer<typeof nodeSchema>;

const assetSchema = z
  .object({
    kind: z.enum(['image', 'audio']),
    /** Content-hashed path: no descriptive file names. png, webp or mp3 (ADR 0007). */
    path: z.string().regex(MEDIA_PATH_PATTERN),
    sha256: z.string().regex(/^[0-9a-f]{64}$/),
    bytes: z
      .number()
      .int()
      .min(1)
      .max(5 * 1024 * 1024),
    altKey: stringKeySchema.optional(),
  })
  .strict()
  .refine(
    (asset) => {
      const extension = mediaExtension(asset.path);
      return extension !== undefined && MEDIA_TYPES[extension].kind === asset.kind;
    },
    { error: 'the file type does not match the asset kind', path: ['path'] },
  );
export type PackAsset = z.infer<typeof assetSchema>;

export const packSchema = z
  .object({
    schemaVersion: z.literal(PACK_SCHEMA_VERSION),
    contentKey: keySchema,
    version: z.string().regex(/^\d+\.\d+\.\d+$/),
    defaultLocale: localeSchema,
    manifest: z
      .object({
        titleKey: stringKeySchema,
        summaryKey: stringKeySchema,
        parentPreviewKey: stringKeySchema,
        ageBands: z.array(z.enum(AGE_BANDS)).min(1),
        estimatedMinutes: z.number().int().min(1).max(240),
        activityCategories: z.array(keySchema).max(10),
        materialKeys: z.array(stringKeySchema).max(20),
        supervisionLevel: z.enum(SUPERVISION_LEVELS),
        setting: z.enum(ADVENTURE_SETTINGS),
      })
      .strict(),
    strings: z.partialRecord(
      localeSchema,
      z.record(stringKeySchema, z.string().trim().min(1).max(600)),
    ),
    characters: z.record(
      keySchema,
      z
        .object({
          nameKey: stringKeySchema,
          expressions: z.array(keySchema).min(1).max(10),
          portraits: z.record(keySchema, keySchema).optional(),
        })
        .strict(),
    ),
    assets: z.record(keySchema, assetSchema),
    variables: z.record(keySchema, z.array(keySchema).min(2).max(10)),
    flags: z.array(keySchema).max(20),
    startNode: keySchema,
    nodes: z.record(keySchema, nodeSchema),
  })
  .strict();
export type Pack = z.infer<typeof packSchema>;
