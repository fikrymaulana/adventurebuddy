import type { ApiErrorCode, ApiErrorResponse } from '@adventure-buddy/contracts';
import type { FastifyInstance } from 'fastify';

/** An expected failure with a stable code for clients. Messages are safe to show to a parent. */
export class ApiError extends Error {
  readonly statusCode: number;
  readonly code: ApiErrorCode;
  /** Extra top-level fields for the response body, defined by a contract (e.g. `current`). */
  readonly extra: Record<string, unknown> | undefined;

  constructor(
    statusCode: number,
    code: ApiErrorCode,
    message: string,
    extra?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'ApiError';
    this.statusCode = statusCode;
    this.code = code;
    this.extra = extra;
  }
}

export const unauthenticated = () =>
  new ApiError(401, 'unauthenticated', 'Please sign in to continue.');
export const notFound = () => new ApiError(404, 'not_found', 'Not found.');
export const rateLimited = () =>
  new ApiError(429, 'rate_limited', 'Too many attempts. Please wait a few minutes and try again.');

export function errorBody(code: ApiErrorCode, message: string): ApiErrorResponse {
  return { error: { code, message } };
}

/** Returns the 4xx status attached to an error (e.g. malformed JSON, validation), if any. */
function clientErrorStatus(error: unknown): number | undefined {
  if (typeof error !== 'object' || error === null || !('statusCode' in error)) return undefined;
  const { statusCode } = error;
  return typeof statusCode === 'number' && statusCode >= 400 && statusCode < 500
    ? statusCode
    : undefined;
}

/** JSON 404s and error bodies that never echo internal messages, stack traces or input. */
export function registerErrorHandling(app: FastifyInstance): void {
  app.setNotFoundHandler((_request, reply) => {
    void reply.code(404).send(errorBody('not_found', 'Not found.'));
  });

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof ApiError) {
      void reply
        .code(error.statusCode)
        .send({ ...error.extra, ...errorBody(error.code, error.message) });
      return;
    }
    const status = clientErrorStatus(error);
    if (status === undefined) {
      request.log.error({ err: error }, 'request failed');
      void reply.code(500).send(errorBody('internal_error', 'Something went wrong.'));
      return;
    }
    if (status === 415) {
      void reply
        .code(415)
        .send(errorBody('unsupported_media_type', 'Requests must be sent as JSON.'));
      return;
    }
    void reply.code(status).send(errorBody('bad_request', 'The request could not be processed.'));
  });
}
