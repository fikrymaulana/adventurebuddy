import {
  idSchema,
  sessionCommandRequestSchema,
  sessionViewSchema,
  startSessionRequestSchema,
} from '@adventure-buddy/contracts';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireAuth } from '../auth/session.ts';
import type { SessionService } from '../sessions/service.ts';
import type { ZodTypeProvider } from '../zod.ts';

const paramsSchema = z.object({ sessionId: idSchema }).strict();

/**
 * Adventure sessions. The server owns the session: the browser sends intent and receives only
 * the current step. Every route is scoped to the signed-in parent; another parent's session is
 * indistinguishable from one that does not exist (404).
 */
export function sessionRoutes(app: FastifyInstance, { sessions }: { sessions: SessionService }) {
  const api = app.withTypeProvider<ZodTypeProvider>();

  api.post(
    '/api/v1/adventure-sessions',
    {
      schema: {
        body: startSessionRequestSchema,
        response: { 200: sessionViewSchema, 201: sessionViewSchema },
      },
    },
    async (request, reply) => {
      const { userId } = requireAuth(request);
      const { created, view } = await sessions.start(userId, request.body);
      // 200 means the child's open session for this adventure was resumed instead.
      return reply.code(created ? 201 : 200).send(view);
    },
  );

  api.get(
    '/api/v1/adventure-sessions/:sessionId',
    { schema: { params: paramsSchema, response: { 200: sessionViewSchema } } },
    async (request) => {
      const { userId } = requireAuth(request);
      return sessions.get(userId, request.params.sessionId);
    },
  );

  api.post(
    '/api/v1/adventure-sessions/:sessionId/commands',
    {
      schema: {
        params: paramsSchema,
        body: sessionCommandRequestSchema,
        response: { 200: sessionViewSchema },
      },
    },
    async (request) => {
      const { userId } = requireAuth(request);
      return sessions.command(userId, request.params.sessionId, request.body);
    },
  );

  for (const [path, command] of [
    ['pause', 'pause'],
    ['abandon', 'stop'],
  ] as const) {
    api.post(
      `/api/v1/adventure-sessions/:sessionId/${path}`,
      { schema: { params: paramsSchema, response: { 200: sessionViewSchema } } },
      async (request) => {
        const { userId } = requireAuth(request);
        return sessions.control(userId, request.params.sessionId, command);
      },
    );
  }
}
