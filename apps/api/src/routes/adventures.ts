import {
  adventureDetailSchema,
  adventureSummarySchema,
  idSchema,
  type AdventureDetail,
  type AdventureSummary,
} from '@adventure-buddy/contracts';
import {
  findPublishedAdventure,
  listPublishedAdventures,
  type AdventureSummaryRow,
  type Database,
} from '@adventure-buddy/database';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireAuth } from '../auth/session.ts';
import { notFound } from '../errors.ts';
import type { ZodTypeProvider } from '../zod.ts';

const listResponseSchema = z.object({ items: z.array(adventureSummarySchema) }).strict();
const paramsSchema = z.object({ adventureId: idSchema }).strict();

export function toSummary(row: AdventureSummaryRow): AdventureSummary {
  return {
    id: row.id,
    title: row.title,
    summary: row.summary,
    ageBands: row.ageBands,
    estimatedMinutes: row.estimatedMinutes,
    activityCategories: row.activityCategories,
    supervisionLevel: row.supervisionLevel,
    setting: row.setting,
  };
}

/** The parent-facing catalogue: display metadata only, never the scenario graph. */
export function adventureRoutes(app: FastifyInstance, { db }: { db: Database }): void {
  const api = app.withTypeProvider<ZodTypeProvider>();

  api.get(
    '/api/v1/adventures',
    { schema: { response: { 200: listResponseSchema } } },
    async (request) => {
      requireAuth(request);
      const rows = await listPublishedAdventures(db);
      return { items: rows.map(toSummary) };
    },
  );

  api.get(
    '/api/v1/adventures/:adventureId',
    { schema: { params: paramsSchema, response: { 200: adventureDetailSchema } } },
    async (request): Promise<AdventureDetail> => {
      requireAuth(request);
      const row = await findPublishedAdventure(db, request.params.adventureId);
      if (!row) throw notFound();
      return {
        ...toSummary(row),
        parentPreview: row.parentPreview,
        requiredMaterials: row.requiredMaterials,
      };
    },
  );
}
