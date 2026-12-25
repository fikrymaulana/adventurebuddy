import type { ContentProvider } from '@adventure-buddy/content-provider';
import type { Database } from '@adventure-buddy/database';
import cookie from '@fastify/cookie';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import Fastify, { type FastifyInstance, type FastifyServerOptions } from 'fastify';
import { registerOriginGuard } from './auth/origin-guard.ts';
import { registerSessionResolution } from './auth/session.ts';
import { rateLimited, registerErrorHandling } from './errors.ts';
import { guestRoutes } from './routes/guest.ts';
import { adventureRoutes } from './routes/adventures.ts';
import { authRoutes } from './routes/auth.ts';
import { childRoutes } from './routes/children.ts';
import { healthRoutes, type HealthRouteOptions } from './routes/health.ts';
import { sessionRoutes } from './routes/sessions.ts';
import { createSessionService } from './sessions/service.ts';
import { serializerCompiler, validatorCompiler } from './zod.ts';

export interface BuildAppOptions extends HealthRouteOptions {
  logger: NonNullable<FastifyServerOptions['logger']>;
  db: Database;
  /** Loads the immutable, validated pack a session is pinned to. */
  content: ContentProvider;
  guestChecksums?: readonly string[] | undefined;
  /** Clock for session expiry; tests substitute it. */
  now?: () => Date;
  /** Origins allowed to make state-changing requests (ADR 0005). */
  webOrigins: readonly string[];
  /** Secure, `__Host-` prefixed session cookie. True outside local development. */
  secureCookies: boolean;
  /** Trust X-Forwarded-For from a reverse proxy when identifying clients for rate limits. */
  trustProxy?: boolean;
}

/** Request bodies are small commands; reject anything larger early. */
const BODY_LIMIT_BYTES = 64 * 1024;

export const loggerRedactPaths = [
  'req.headers.authorization',
  'req.headers.cookie',
  'res.headers["set-cookie"]',
];

/**
 * Builds the HTTP application without binding a port or opening connections, so tests can
 * inject requests and substitute dependencies.
 */
export async function buildApp(options: BuildAppOptions): Promise<FastifyInstance> {
  const app = Fastify({
    logger: options.logger,
    bodyLimit: BODY_LIMIT_BYTES,
    trustProxy: options.trustProxy ?? false,
  });
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  registerErrorHandling(app);

  // The API only serves JSON: forbid everything a browser could load or frame from it.
  await app.register(helmet, {
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        defaultSrc: ["'none'"],
        baseUri: ["'none'"],
        formAction: ["'none'"],
        frameAncestors: ["'none'"],
      },
    },
  });

  // Authenticated and scenario responses must never be cached by browsers or proxies.
  app.addHook('onSend', async (_request, reply) => {
    // Routes may set a stricter value (media: `private, no-store`).
    if (!reply.hasHeader('cache-control')) reply.header('cache-control', 'no-store');
  });

  // Only routes that opt in are limited (credential endpoints).
  await app.register(rateLimit, { global: false, errorResponseBuilder: () => rateLimited() });
  await app.register(cookie);
  registerOriginGuard(app, options.webOrigins);
  registerSessionResolution(app, options.db, options);

  healthRoutes(app, options);
  authRoutes(app, options);
  childRoutes(app, options);
  adventureRoutes(app, options);
  guestRoutes(app, options);
  sessionRoutes(app, {
    sessions: createSessionService({
      db: options.db,
      content: options.content,
      ...(options.now ? { now: options.now } : {}),
    }),
  });
  return app;
}
