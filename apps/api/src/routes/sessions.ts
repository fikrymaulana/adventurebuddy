import {
  idSchema,
  sessionCommandRequestSchema,
  sessionViewSchema,
  startSessionRequestSchema,
} from '@adventure-buddy/contracts';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { z } from 'zod';
import { requireAuth } from '../auth/session.ts';
import { errorBody } from '../errors.ts';
import type { SessionService } from '../sessions/service.ts';
import type { ZodTypeProvider } from '../zod.ts';

const paramsSchema = z.object({ sessionId: idSchema }).strict();
/** A content-hashed media file name; anything else is a 400 before any lookup. */
export const mediaParamsSchema = z
  .object({ sessionId: idSchema, file: z.string().regex(/^[0-9a-f]{16,64}\.(?:png|webp|mp3)$/) })
  .strict();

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

  api.get(
    '/api/v1/adventure-sessions/:sessionId/media/:file',
    { schema: { params: mediaParamsSchema } },
    async (request, reply) => {
      const { userId } = requireAuth(request);
      const result = await sessions.media(
        userId,
        request.params.sessionId,
        request.params.file,
        request.headers.range,
      );
      return sendMedia(reply, result);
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

export function sendMedia(
  reply: FastifyReply,
  result: Awaited<ReturnType<SessionService['media']>>,
) {
  void reply
    .header('cache-control', 'private, no-store')
    .header('accept-ranges', 'bytes')
    .header('content-disposition', 'inline');
  if (result.unsatisfiable) {
    return reply
      .code(416)
      .header('content-range', `bytes */${String(result.size)}`)
      .send(errorBody('bad_request', 'The requested range is not available.'));
  }
  const { media } = result;
  void reply.header('content-type', media.contentType);
  if (media.range) {
    const { start, end } = media.range;
    void reply
      .code(206)
      .header('content-range', `bytes ${String(start)}-${String(end)}/${String(media.size)}`)
      .header('content-length', String(end - start + 1));
  } else {
    void reply.code(200).header('content-length', String(media.size));
  }
  return reply.send(media.body);
}
