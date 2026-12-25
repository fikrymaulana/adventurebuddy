import { createEngine, engineStateSchema, type PackAsset } from '@adventure-buddy/adventure-engine';
import {
  AGE_BANDS,
  ageBandSchema,
  type AgeBand,
  guestViewSchema,
  idSchema,
  sessionCommandRequestSchema,
  sessionSummarySchema,
  type GuestView,
  type SessionCommandRequest,
} from '@adventure-buddy/contracts';
import { guestCatalogue, withGuest, type AdventureDetailRow } from '@adventure-buddy/database';
import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { randomUUID, randomInt } from 'node:crypto';
import { z } from 'zod';
import type { BuildAppOptions } from '../app.ts';
import { generateSessionToken, hashSessionToken } from '../auth/session.ts';
import { ApiError, notFound } from '../errors.ts';
import {
  commandHash,
  parseRange,
  commandOf,
  ENGINE_TO_SESSION_STATUS,
  SESSION_TTL_MS,
} from '../sessions/service.ts';
import type { ZodTypeProvider } from '../zod.ts';
import { mediaParamsSchema, sendMedia } from './sessions.ts';
import { toSummary } from './adventures.ts';

const snapshotSchema = z.object({
  session: sessionSummarySchema,
  engine: z.object({ currentNodeKey: z.string(), state: engineStateSchema }),
  checksum: z.string(),
  ageBand: ageBandSchema.default('4-5'),
  completed: z.number().int().min(0).max(3),
  receipts: z.record(z.string(), z.string()),
});
type Snapshot = z.infer<typeof snapshotSchema>;
const startBody = z
  .object({ replace: idSchema.optional(), ageBand: ageBandSchema.default('4-5') })
  .strict();
const base = '/api/v1/guest';
const unavailable = () =>
  new ApiError(
    404,
    'adventure_unavailable',
    'This adventure is unavailable. Please try again later.',
  );

interface RenderedGuest {
  view: GuestView;
  adventure: AdventureDetailRow;
  media: Map<string, PackAsset>;
}

export function pickGuest<T extends { id: string }>(rows: readonly T[], previous?: string) {
  const choices = rows.length > 1 ? rows.filter((row) => row.id !== previous) : rows;
  return choices.length ? choices[randomInt(choices.length)] : undefined;
}

export function guestRoutes(
  app: FastifyInstance,
  { db, content, guestChecksums, secureCookies, now = () => new Date() }: BuildAppOptions,
) {
  const api = app.withTypeProvider<ZodTypeProvider>();
  const cookie = secureCookies ? '__Host-ab_guest' : 'ab_guest';
  function tokenOf(req: FastifyRequest) {
    const value = req.cookies[cookie];
    return value && /^[A-Za-z0-9_-]{43}$/.test(value) ? value : undefined;
  }

  function refreshCookie(reply: FastifyReply, token: string) {
    void reply.setCookie(cookie, token, {
      secure: secureCookies,
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      maxAge: SESSION_TTL_MS / 1000,
    });
  }

  // The cookie identifies a locked snapshot. Selection and replacement are atomic.
  async function play(
    token: string,
    action:
      | { type: 'get' }
      | { type: 'start'; replace: string | undefined; ageBand: AgeBand }
      | { type: 'command'; id: string; body: SessionCommandRequest },
  ) {
    const date = now();
    const stamp = date.toISOString();
    const expiresAt = new Date(date.getTime() + SESSION_TTL_MS);
    return withGuest<RenderedGuest | null>(db, hashSessionToken(token), date, async (raw, tx) => {
      const savedBefore = raw === undefined ? undefined : snapshotSchema.parse(raw);
      if (!savedBefore && action.type === 'get') return { result: null };
      const candidates = await guestCatalogue(tx, guestChecksums);
      const current = candidates.find(
        (row) =>
          row.id === savedBefore?.session.adventureId && row.checksum === savedBefore.checksum,
      );
      let saved = current ? savedBefore : undefined;
      if (
        action.type === 'start' &&
        saved &&
        ['active', 'paused'].includes(saved.session.status) &&
        saved.session.id !== action.replace
      )
        throw new ApiError(409, 'session_conflict', 'An adventure is already open.');
      const ageBand = action.type === 'start' ? action.ageBand : (saved?.ageBand ?? '4-5');
      const eligible = candidates.filter((row) => row.ageBands.includes(ageBand));
      const adventure =
        action.type === 'start' ? pickGuest(eligible, savedBefore?.session.adventureId) : current;
      if (!adventure) {
        if (action.type === 'get') return { result: null };
        throw unavailable();
      }
      const pack = await content.loadPack(
        adventure.contentKey,
        adventure.publishedVersion,
        adventure.checksum,
      );
      if (
        !pack ||
        (guestChecksums === undefined && Object.keys(pack.assets).length > 0) ||
        !adventure.ageBands.includes(ageBand) ||
        !(guestChecksums === undefined ? AGE_BANDS : [ageBand]).every(
          (age) =>
            pack.manifest.ageBands.includes(age) &&
            Object.values(pack.nodes).every(
              (node) => !('safety' in node) || node.safety.ageBands.includes(age),
            ),
        )
      )
        throw unavailable();
      const summary = {
        ...toSummary(adventure),
        ...(guestChecksums && adventure.supervisionLevel === 'adult_participates'
          ? { parentPreview: adventure.parentPreview }
          : {}),
      };
      const engine = createEngine(pack);
      if (action.type === 'start') {
        saved = {
          session: {
            id: randomUUID(),
            childProfileId: randomUUID(),
            adventureId: adventure.id,
            status: 'active',
            sessionVersion: 1,
            startedAt: stamp,
            lastActivityAt: stamp,
            completedAt: null,
            expiresAt: expiresAt.toISOString(),
          },
          engine: engine.initialize().session,
          checksum: adventure.checksum,
          ageBand,
          completed: savedBefore?.completed ?? 0,
          receipts: {},
        };
      }
      if (!saved) {
        if (action.type === 'get') return { result: null };
        throw notFound();
      }
      const view = (s: Snapshot): RenderedGuest => {
        const media = new Map<string, PackAsset>();
        const step =
          s.session.status === 'abandoned'
            ? null
            : engine.currentStep(s.engine, {
                resolveAssetUrl: (asset) => {
                  media.set(asset.path, asset);
                  return base + '/' + s.session.id + '/' + asset.path;
                },
              });
        return {
          adventure,
          media,
          view: {
            session: s.session,
            adventure: summary,
            remindParent: s.completed === 2 && s.session.status === 'completed',
            step,
          },
        };
      };
      if (action.type === 'get') return { result: view(saved) };
      if (action.type === 'command') {
        const { session } = saved;
        if (action.id !== session.id) throw notFound();
        const body = action.body;
        const hash = commandHash(body);
        const key = body.idempotencyKey;
        if (Object.hasOwn(saved.receipts, key)) {
          if (saved.receipts[key] !== hash)
            throw new ApiError(422, 'idempotency_key_reused', 'Use a new request key.');
          return { result: view(saved) };
        }
        if (body.expectedSessionVersion !== session.sessionVersion)
          throw new ApiError(409, 'session_conflict', 'This adventure moved on.');
        const next = engine.applyCommand(saved.engine, commandOf(body));
        if (!next.ok)
          throw new ApiError(422, 'invalid_command', 'That does not fit the current step.');
        saved.engine = next.session;
        session.status = ENGINE_TO_SESSION_STATUS[next.session.state.status];
        session.sessionVersion++;
        session.lastActivityAt = stamp;
        session.expiresAt = expiresAt.toISOString();
        if (session.status === 'completed') {
          session.completedAt = stamp;
          saved.completed = Math.min(3, saved.completed + 1);
        }
        // Older retries are still protected by the expected version.
        saved.receipts = Object.fromEntries([
          ...Object.entries(saved.receipts).slice(-31),
          [key, hash],
        ]);
      }
      return { result: view(saved), save: { snapshot: saved, expiresAt } };
    });
  }
  const config = { rateLimit: { max: 120, timeWindow: '1 minute' } };
  api.get(
    base,
    { config, schema: { response: { 200: guestViewSchema.nullable() } } },
    async (req) => {
      const token = tokenOf(req);
      return token ? ((await play(token, { type: 'get' }))?.view ?? null) : null;
    },
  );
  api.post(
    base,
    {
      config: { rateLimit: { max: 20, timeWindow: '1 minute' } },
      schema: { body: startBody, response: { 200: guestViewSchema } },
    },
    async (req, reply) => {
      const token = tokenOf(req) ?? generateSessionToken();
      const result = await play(token, {
        type: 'start',
        replace: req.body.replace,
        ageBand: req.body.ageBand,
      });
      if (!result) throw unavailable();
      refreshCookie(reply, token);
      return result.view;
    },
  );
  api.get(
    base + '/:sessionId/media/:file',
    { config, schema: { params: mediaParamsSchema } },
    async (req, reply) => {
      const token = tokenOf(req);
      if (!token) throw notFound();
      const current = await play(token, { type: 'get' });
      if (current?.view.session.id !== req.params.sessionId) throw notFound();
      const asset = current.media.get('media/' + req.params.file);
      if (!asset) throw notFound();
      const range = parseRange(req.headers.range, asset.bytes);
      if (range === 'unsatisfiable')
        return sendMedia(reply, { unsatisfiable: true, size: asset.bytes });
      const media = await content.openMedia(
        current.adventure.contentKey,
        current.adventure.publishedVersion,
        asset.path,
        range,
      );
      if (!media) throw notFound();
      return sendMedia(reply, { unsatisfiable: false, media });
    },
  );
  api.post(
    base + '/:sessionId/commands',
    {
      config,
      schema: {
        params: z.object({ sessionId: idSchema }).strict(),
        body: sessionCommandRequestSchema,
        response: { 200: guestViewSchema },
      },
    },
    async (req, reply) => {
      const token = tokenOf(req);
      if (!token) throw notFound();
      const result = await play(token, {
        type: 'command',
        id: req.params.sessionId,
        body: req.body,
      });
      if (!result) throw notFound();
      refreshCookie(reply, token);
      return result.view;
    },
  );
}
