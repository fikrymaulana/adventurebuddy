import {
  childProfileResponseSchema,
  childHistorySchema,
  createChildProfileRequestSchema,
  idSchema,
  updateChildProfileRequestSchema,
  type ChildProfileResponse,
} from '@adventure-buddy/contracts';
import {
  createChildProfile,
  findChildProfile,
  listChildProfiles,
  listCompletionsForChild,
  softDeleteChildProfile,
  updateChildProfile,
  type ChildProfile,
  type Database,
} from '@adventure-buddy/database';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireAuth } from '../auth/session.ts';
import { ApiError, notFound } from '../errors.ts';
import type { ZodTypeProvider } from '../zod.ts';

/** Profiles one parent may have. Keeps a stolen session from filling the table. */
export const MAX_CHILD_PROFILES = 10;

const childParamsSchema = z.object({ childId: idSchema }).strict();
const childListResponseSchema = z.object({ items: z.array(childProfileResponseSchema) }).strict();

function toResponse(profile: ChildProfile): ChildProfileResponse {
  return {
    id: profile.id,
    nickname: profile.nickname,
    ageBand: profile.ageBand,
    preferences: profile.preferences,
    createdAt: profile.createdAt.toISOString(),
    updatedAt: profile.updatedAt.toISOString(),
  };
}

/**
 * Child profile CRUD. Every query is scoped to the signed-in parent; another parent's profile
 * is indistinguishable from one that does not exist (404).
 */
export function childRoutes(app: FastifyInstance, { db }: { db: Database }): void {
  const api = app.withTypeProvider<ZodTypeProvider>();

  api.get(
    '/api/v1/children',
    { schema: { response: { 200: childListResponseSchema } } },
    async (request) => {
      const { userId } = requireAuth(request);
      const profiles = await listChildProfiles(db, userId);
      return { items: profiles.map(toResponse) };
    },
  );

  api.post(
    '/api/v1/children',
    {
      schema: {
        body: createChildProfileRequestSchema,
        response: { 201: childProfileResponseSchema },
      },
    },
    async (request, reply) => {
      const { userId } = requireAuth(request);
      // Not atomic with the insert; a parent racing themselves could exceed it by one or two.
      const existing = await listChildProfiles(db, userId);
      if (existing.length >= MAX_CHILD_PROFILES) {
        throw new ApiError(
          409,
          'limit_reached',
          `An account can have up to ${String(MAX_CHILD_PROFILES)} child profiles.`,
        );
      }
      const profile = await createChildProfile(db, { userId, ...request.body });
      return reply.code(201).send(toResponse(profile));
    },
  );

  api.get(
    '/api/v1/children/:childId',
    { schema: { params: childParamsSchema, response: { 200: childProfileResponseSchema } } },
    async (request) => {
      const { userId } = requireAuth(request);
      const profile = await findChildProfile(db, {
        userId,
        childProfileId: request.params.childId,
      });
      if (!profile) throw notFound();
      return toResponse(profile);
    },
  );

  api.get(
    '/api/v1/children/:childId/history',
    { schema: { params: childParamsSchema, response: { 200: childHistorySchema } } },
    async (request) => {
      const { userId } = requireAuth(request);
      const input = { userId, childProfileId: request.params.childId };
      if (!(await findChildProfile(db, input))) throw notFound();
      const items = await listCompletionsForChild(db, input);
      return {
        items: items.map(({ id, title, completedAt }) => ({
          id,
          title,
          completedAt: completedAt.toISOString(),
        })),
      };
    },
  );

  api.patch(
    '/api/v1/children/:childId',
    {
      schema: {
        params: childParamsSchema,
        body: updateChildProfileRequestSchema,
        response: { 200: childProfileResponseSchema },
      },
    },
    async (request) => {
      const { userId } = requireAuth(request);
      const { nickname, ageBand, preferences } = request.body;
      const profile = await updateChildProfile(db, {
        userId,
        childProfileId: request.params.childId,
        changes: {
          ...(nickname === undefined ? {} : { nickname }),
          ...(ageBand === undefined ? {} : { ageBand }),
          ...(preferences === undefined ? {} : { preferences }),
        },
      });
      if (!profile) throw notFound();
      return toResponse(profile);
    },
  );

  api.delete(
    '/api/v1/children/:childId',
    { schema: { params: childParamsSchema, response: { 204: z.undefined() } } },
    async (request, reply) => {
      const { userId } = requireAuth(request);
      const deleted = await softDeleteChildProfile(db, {
        userId,
        childProfileId: request.params.childId,
      });
      if (!deleted) throw notFound();
      return reply.code(204).send();
    },
  );
}
