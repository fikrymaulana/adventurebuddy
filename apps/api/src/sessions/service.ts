import {
  createEngine,
  engineStateSchema,
  type AdventureEngine,
  type EngineSession,
  type PackAsset,
} from '@adventure-buddy/adventure-engine';
import type { ByteRange, ContentProvider } from '@adventure-buddy/content-provider';
import {
  adventureCommandSchema,
  type AdventureCommand,
  type SessionCommandRequest,
  type SessionSummary,
  type SessionView,
} from '@adventure-buddy/contracts';
import {
  applySessionTransition,
  createSession,
  findCommandReceipt,
  findPublishedAdventure,
  findSessionContext,
  type Database,
  type SessionContext,
  type SessionRecord,
} from '@adventure-buddy/database';
import { createHash } from 'node:crypto';
import { ApiError, notFound } from '../errors.ts';

/** An unfinished session stays resumable this long after its last step. */
export const SESSION_TTL_MS = 24 * 60 * 60 * 1000;

export const ENGINE_TO_SESSION_STATUS = {
  active: 'active',
  paused: 'paused',
  completed: 'completed',
  stopped: 'abandoned',
} as const;

export interface SessionServiceDeps {
  db: Database;
  content: ContentProvider;
  now?: () => Date;
}

const sessionEnded = () =>
  new ApiError(409, 'session_ended', 'This adventure has finished. Start it again to play.');

const conflict = (current: SessionView) =>
  new ApiError(409, 'session_conflict', 'This adventure moved on. Showing the latest step.', {
    current,
  });

function toSummary(session: SessionRecord): SessionSummary {
  return {
    id: session.id,
    childProfileId: session.childProfileId,
    adventureId: session.adventureId,
    status: session.status,
    sessionVersion: session.sessionVersion,
    startedAt: session.startedAt.toISOString(),
    lastActivityAt: session.lastActivityAt.toISOString(),
    completedAt: session.completedAt?.toISOString() ?? null,
    expiresAt: session.expiresAt.toISOString(),
  };
}

function engineSession(session: SessionRecord): EngineSession {
  return { currentNodeKey: session.currentNodeKey, state: engineStateSchema.parse(session.state) };
}

/**
 * A hash of everything in the command except its retry key, so a reused key with a different
 * command (or a different expected version) is detected.
 */
export function commandHash(request: SessionCommandRequest): string {
  const canonical = Object.entries(request)
    .filter(([key]) => key !== 'idempotencyKey')
    .sort(([a], [b]) => a.localeCompare(b));
  return createHash('sha256').update(JSON.stringify(canonical)).digest('hex');
}

/** The URL of a media file, scoped to one session (ADR 0007 §3). No bucket or asset keys. */
export function mediaUrl(sessionId: string, path: string): string {
  return `/api/v1/adventure-sessions/${sessionId}/media/${path.replace(/^media\//, '')}`;
}

/** The engine-facing part of a command request: the command without version and retry key. */
export function commandOf(request: SessionCommandRequest): AdventureCommand {
  const fields = Object.entries(request).filter(
    ([key]) => key !== 'idempotencyKey' && key !== 'expectedSessionVersion',
  );
  return adventureCommandSchema.parse(Object.fromEntries(fields));
}

/**
 * Reads a single `bytes=` range (RFC 9110). Multiple ranges or malformed headers are ignored, so
 * the whole file is sent; a range outside the file is unsatisfiable.
 */
export function parseRange(
  header: string | undefined,
  size: number,
): ByteRange | 'unsatisfiable' | undefined {
  const match = header === undefined ? null : /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match) return undefined;
  const [, first = '', last = ''] = match;
  if (first === '' && last === '') return undefined;
  if (first === '') {
    const length = Number(last);
    if (length === 0) return 'unsatisfiable';
    return { start: Math.max(0, size - length), end: size - 1 };
  }
  const start = Number(first);
  const end = last === '' ? size - 1 : Math.min(Number(last), size - 1);
  if (start >= size || start > end) return 'unsatisfiable';
  return { start, end };
}

export function createSessionService({ db, content, now = () => new Date() }: SessionServiceDeps) {
  const expiry = () => new Date(now().getTime() + SESSION_TTL_MS);

  async function engineFor(contentKey: string, version: string, checksum: string) {
    // Throws ContentIntegrityError if the stored pack no longer matches its publication.
    const pack = await content.loadPack(contentKey, version, checksum);
    if (!pack) throw new Error(`published pack ${contentKey}@${version} is missing`);
    return createEngine(pack);
  }

  function view(engine: AdventureEngine, session: SessionRecord): SessionView {
    const ended = session.status === 'abandoned' || session.status === 'expired';
    return {
      session: toSummary(session),
      step: ended
        ? null
        : engine.currentStep(engineSession(session), {
            resolveAssetUrl: ({ path }) => mediaUrl(session.id, path),
          }),
    };
  }

  /** The media files the session's current step shows, by path; empty once it has ended. */
  function currentMedia(engine: AdventureEngine, session: SessionRecord) {
    const files = new Map<string, PackAsset>();
    if (session.status === 'abandoned' || session.status === 'expired') return files;
    engine.currentStep(engineSession(session), {
      resolveAssetUrl: (asset) => {
        files.set(asset.path, asset);
        return '';
      },
    });
    return files;
  }

  /**
   * Loads an owned session and its pinned engine. Sessions whose content was withdrawn end here
   * (ADR 0006); overdue sessions were already expired by the repository.
   */
  async function load(userId: string, sessionId: string) {
    let context: SessionContext | undefined = await findSessionContext(db, { userId, sessionId });
    if (!context) throw notFound();
    const engine = await engineFor(
      context.contentKey,
      context.session.contentVersion,
      context.publication.checksum,
    );
    const { session } = context;
    if (
      context.publication.status === 'withdrawn' &&
      (session.status === 'active' || session.status === 'paused')
    ) {
      await applySessionTransition(db, {
        userId,
        sessionId,
        expectedVersion: session.sessionVersion,
        next: { currentNodeKey: session.currentNodeKey, state: session.state, status: 'abandoned' },
        event: { eventType: 'session.withdrawn' },
      });
      context = await findSessionContext(db, { userId, sessionId });
      if (!context) throw notFound();
    }
    return { context, engine };
  }

  /** Applies one engine command at an expected version and stores the result. */
  async function transition(
    userId: string,
    context: SessionContext,
    engine: AdventureEngine,
    command: AdventureCommand,
    receipt?: { idempotencyKey: string; commandHash: string },
  ) {
    const { session } = context;
    if (session.status !== 'active' && session.status !== 'paused') throw sessionEnded();
    const result = engine.applyCommand(engineSession(session), command);
    if (!result.ok) {
      if (result.error === 'session_paused') {
        throw new ApiError(409, 'session_paused', 'The adventure is paused. Resume to carry on.');
      }
      if (result.error === 'session_ended') throw sessionEnded();
      throw new ApiError(422, 'invalid_command', 'That does not fit the current step.');
    }
    const status = ENGINE_TO_SESSION_STATUS[result.session.state.status];
    // The completion records the last reward earned, which comes only from the pack.
    const reward = status === 'completed' ? result.session.state.rewards.at(-1) : undefined;
    return applySessionTransition(db, {
      userId,
      sessionId: session.id,
      expectedVersion: session.sessionVersion,
      next: {
        currentNodeKey: result.session.currentNodeKey,
        state: result.session.state,
        status,
        ...(status === 'active' || status === 'paused' ? { expiresAt: expiry() } : {}),
      },
      event: { eventType: result.event.type, metadata: result.event.metadata, ...receipt },
      ...(reward === undefined ? {} : { rewardKey: reward }),
    });
  }

  async function get(userId: string, sessionId: string): Promise<SessionView> {
    const { context, engine } = await load(userId, sessionId);
    return view(engine, context.session);
  }

  return {
    get,

    /**
     * Opens a media file for the session's current step only: the parent owns the session, the
     * child profile exists, the content is not withdrawn, and the step shows this file.
     */
    async media(userId: string, sessionId: string, file: string, rangeHeader?: string) {
      const { context, engine } = await load(userId, sessionId);
      const asset = currentMedia(engine, context.session).get(`media/${file}`);
      if (!asset) throw notFound();
      const range = parseRange(rangeHeader, asset.bytes);
      if (range === 'unsatisfiable') return { unsatisfiable: true as const, size: asset.bytes };
      const media = await content.openMedia(
        context.contentKey,
        context.session.contentVersion,
        asset.path,
        range,
      );
      if (!media) throw new Error(`media ${asset.path} missing from a loaded pack`);
      return { unsatisfiable: false as const, media };
    },

    /** Starts an adventure for a child, or resumes the child's open session for it. */
    async start(userId: string, input: { childProfileId: string; adventureId: string }) {
      const adventure = await findPublishedAdventure(db, input.adventureId);
      if (!adventure) {
        throw new ApiError(404, 'adventure_unavailable', 'This adventure is not available.');
      }
      const engine = await engineFor(
        adventure.contentKey,
        adventure.publishedVersion,
        adventure.checksum,
      );
      const { session, event } = engine.initialize();
      const created = await createSession(db, {
        userId,
        childProfileId: input.childProfileId,
        adventureId: input.adventureId,
        contentVersion: adventure.publishedVersion,
        currentNodeKey: session.currentNodeKey,
        state: session.state,
        expiresAt: expiry(),
        event: { eventType: event.type, metadata: event.metadata },
      });
      if (created.ok) {
        return { created: true, view: view(engine, created.session) };
      }
      if (created.reason !== 'already_open') {
        if (created.reason === 'child_not_found') throw notFound();
        throw new ApiError(404, 'adventure_unavailable', 'This adventure is not available.');
      }
      // Resume on the version the open session is pinned to, which may be older.
      return { created: false, view: await get(userId, created.session.id) };
    },

    /**
     * Applies a child's command. A retried request (same key, same command) returns the current
     * view without applying it again; a stale version returns a conflict with the current view.
     */
    async command(userId: string, sessionId: string, request: SessionCommandRequest) {
      const hash = commandHash(request);
      const replay = async (context: SessionContext, engine: AdventureEngine) => {
        const receipt = await findCommandReceipt(db, {
          sessionId: context.session.id,
          idempotencyKey: request.idempotencyKey,
        });
        if (!receipt) return undefined;
        if (receipt.commandHash !== hash) {
          throw new ApiError(
            422,
            'idempotency_key_reused',
            'This request key was already used for a different command.',
          );
        }
        return view(engine, context.session);
      };

      const { context, engine } = await load(userId, sessionId);
      const replayed = await replay(context, engine);
      if (replayed) return replayed;
      if (context.session.status !== 'active' && context.session.status !== 'paused') {
        throw sessionEnded();
      }
      if (request.expectedSessionVersion !== context.session.sessionVersion) {
        throw conflict(view(engine, context.session));
      }

      const result = await transition(userId, context, engine, commandOf(request), {
        idempotencyKey: request.idempotencyKey,
        commandHash: hash,
      });
      if (result.ok) return view(engine, result.session);

      // Lost a race: if it was this same request, it already succeeded.
      const latest = await load(userId, sessionId);
      const raced = await replay(latest.context, latest.engine);
      if (raced) return raced;
      if (result.reason === 'not_found') throw notFound();
      if (result.reason === 'version_conflict') {
        throw conflict(view(latest.engine, latest.context.session));
      }
      throw sessionEnded();
    },

    /** Parent or player controls with no version: pause, or abandon (stop). Repeatable. */
    async control(userId: string, sessionId: string, command: 'pause' | 'stop') {
      for (let attempt = 0; attempt < 3; attempt++) {
        const { context, engine } = await load(userId, sessionId);
        const { status } = context.session;
        if (command === 'pause' && status === 'paused') {
          return view(engine, context.session);
        }
        if (command === 'stop' && status === 'abandoned') {
          return view(engine, context.session);
        }
        const result = await transition(userId, context, engine, { command });
        if (result.ok) return view(engine, result.session);
        if (result.reason !== 'version_conflict') throw sessionEnded();
      }
      throw new ApiError(409, 'session_conflict', 'The adventure is busy. Please try again.');
    },
  };
}

export type SessionService = ReturnType<typeof createSessionService>;
