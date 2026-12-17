import type { FastifyInstance } from 'fastify';
import { ApiError } from '../errors.ts';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Cross-site request forgery defence (ADR 0005), alongside the SameSite=Lax cookie:
 * - every state-changing request must carry an `Origin` header on the allowlist;
 * - any request body must be `application/json`, which a plain HTML form cannot send.
 */
export function registerOriginGuard(app: FastifyInstance, webOrigins: readonly string[]): void {
  const allowed = new Set(webOrigins);
  app.addHook('onRequest', (request, _reply, done) => {
    if (SAFE_METHODS.has(request.method)) {
      done();
      return;
    }

    const origin = request.headers.origin;
    if (origin === undefined || !allowed.has(origin)) {
      done(new ApiError(403, 'forbidden_origin', 'This request is not allowed from this page.'));
      return;
    }

    const hasBody =
      request.headers['transfer-encoding'] !== undefined ||
      Number(request.headers['content-length'] ?? '0') > 0;
    const mediaType = request.headers['content-type']?.split(';')[0]?.trim().toLowerCase();
    if (hasBody && mediaType !== 'application/json') {
      done(new ApiError(415, 'unsupported_media_type', 'Requests must be sent as JSON.'));
      return;
    }
    done();
  });
}
