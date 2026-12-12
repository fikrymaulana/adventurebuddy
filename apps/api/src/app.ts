import type { ApiErrorResponse } from '@adventure-buddy/contracts';
import helmet from '@fastify/helmet';
import Fastify, { type FastifyInstance, type FastifyServerOptions } from 'fastify';
import { healthRoutes, type HealthRouteOptions } from './routes/health.ts';

export interface BuildAppOptions extends HealthRouteOptions {
  logger: NonNullable<FastifyServerOptions['logger']>;
}

/** Request bodies are small commands; reject anything larger early. */
const BODY_LIMIT_BYTES = 64 * 1024;

export const loggerRedactPaths = [
  'req.headers.authorization',
  'req.headers.cookie',
  'res.headers["set-cookie"]',
];

/** Returns the 4xx status Fastify attached to an error (e.g. malformed JSON), if any. */
function clientErrorStatus(error: unknown): number | undefined {
  if (typeof error !== 'object' || error === null || !('statusCode' in error)) return undefined;
  const { statusCode } = error;
  return typeof statusCode === 'number' && statusCode >= 400 && statusCode < 500
    ? statusCode
    : undefined;
}

function errorBody(code: string, message: string): ApiErrorResponse {
  return { error: { code, message } };
}

/**
 * Builds the HTTP application without binding a port or opening connections, so tests can
 * inject requests and substitute dependencies.
 */
export async function buildApp(options: BuildAppOptions): Promise<FastifyInstance> {
  const app = Fastify({ logger: options.logger, bodyLimit: BODY_LIMIT_BYTES });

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
    reply.header('cache-control', 'no-store');
  });

  app.setNotFoundHandler((_request, reply) => {
    void reply.code(404).send(errorBody('not_found', 'Not found.'));
  });

  app.setErrorHandler((error, request, reply) => {
    const status = clientErrorStatus(error) ?? 500;
    if (status >= 500) request.log.error({ err: error }, 'request failed');
    // Never echo internal error messages or stack traces to the client.
    void reply
      .code(status)
      .send(
        status >= 500
          ? errorBody('internal_error', 'Something went wrong.')
          : errorBody('bad_request', 'The request could not be processed.'),
      );
  });

  healthRoutes(app, options);
  return app;
}
