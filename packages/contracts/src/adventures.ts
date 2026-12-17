import { z } from 'zod';
import { ageBandSchema } from './children.ts';
import { idSchema, slugSchema } from './common.ts';

/**
 * How much adult involvement an adventure needs. Placeholder values pending owner confirmation;
 * the database check constraint mirrors this list.
 */
export const SUPERVISION_LEVELS = ['adult_nearby', 'adult_participates'] as const;
export const supervisionLevelSchema = z.enum(SUPERVISION_LEVELS);
export type SupervisionLevel = z.infer<typeof supervisionLevelSchema>;

export const ADVENTURE_SETTINGS = ['indoor', 'outdoor', 'either'] as const;
export const adventureSettingSchema = z.enum(ADVENTURE_SETTINGS);
export type AdventureSetting = z.infer<typeof adventureSettingSchema>;

/**
 * A catalogue entry as listed to a parent. Display metadata only: no scenario graph, node keys,
 * dialogue or asset manifests (PRODUCT-SPECIFICATION FR-03).
 */
export const adventureSummarySchema = z
  .object({
    id: idSchema,
    title: z.string().min(1).max(120),
    summary: z.string().min(1).max(500),
    ageBands: z.array(ageBandSchema).min(1),
    estimatedMinutes: z.number().int().min(1).max(240),
    activityCategories: z.array(slugSchema).max(10),
    supervisionLevel: supervisionLevelSchema,
    setting: adventureSettingSchema,
  })
  .strict();
export type AdventureSummary = z.infer<typeof adventureSummarySchema>;

/** The parent-facing detail view: summary fields plus preview and materials. */
export const adventureDetailSchema = adventureSummarySchema
  .extend({
    parentPreview: z.string().min(1).max(2000),
    requiredMaterials: z.array(z.string().min(1).max(80)).max(20),
  })
  .strict();
export type AdventureDetail = z.infer<typeof adventureDetailSchema>;
