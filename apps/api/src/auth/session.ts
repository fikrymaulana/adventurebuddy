import { findActiveAuthSession, type Database } from '@adventure-buddy/database';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { createHash, randomBytes } from 'node:crypto';
import { unauthenticated } from '../errors.ts';

/** ADR 0005 session lifetimes. */
export const SESSION_IDLE_TIMEOUT_SECONDS = 7 * 24 * 60 * 60;
export const SESSION_ABSOLUTE_TIMEOUT_SECONDS = 30 * 24 * 60 * 60;

export interface AuthContext {
  sessionId: string;
  userId: string;
  email: string;
  userCreatedAt: Date;
}

declare module 'fastify' {
  interface FastifyRequest {
    /** The signed-in parent, or null. Resolved from the session cookie on every request. */
    auth: AuthContext | null;
  }
}

/** 256 bits from the OS CSPRNG. Sent only in the cookie. */
export function generateSessionToken(): string {
  return randomBytes(32).toString('base64url');
}

/** What the database stores in place of the token. */
export function hashSessionToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function sessionExpiry(): Date {
  return new Date(Date.now() + SESSION_ABSOLUTE_TIMEOUT_SECONDS * 1000);
}

export interface SessionCookieOptions {
  secureCookies: boolean;
}

export function sessionCookieName({ secureCookies }: SessionCookieOptions): string {
  // `__Host-` requires Secure, so it is only usable over HTTPS.
  return secureCookies ? '__Host-ab_session' : 'ab_session';
}

function cookieAttributes({ secureCookies }: SessionCookieOptions) {
  return { httpOnly: true, sameSite: 'lax', path: '/', secure: secureCookies } as const;
}

export function setSessionCookie(
  reply: FastifyReply,
  token: string,
  options: SessionCookieOptions,
): void {
  void reply.setCookie(sessionCookieName(options), token, {
    ...cookieAttributes(options),
    maxAge: SESSION_ABSOLUTE_TIMEOUT_SECONDS,
  });
}

export function clearSessionCookie(reply: FastifyReply, options: SessionCookieOptions): void {
  void reply.clearCookie(sessionCookieName(options), cookieAttributes(options));
}

/** Resolves `request.auth` from the session cookie for every request. */
export function registerSessionResolution(
  app: FastifyInstance,
  db: Database,
  options: SessionCookieOptions,
): void {
  app.decorateRequest('auth', null);
  const name = sessionCookieName(options);
  app.addHook('onRequest', async (request) => {
    request.auth = null;
    const token = request.cookies[name];
    // Reject obviously malformed values without a database round trip.
    if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) return;
    const session = await findActiveAuthSession(db, {
      tokenHash: hashSessionToken(token),
      idleTimeoutSeconds: SESSION_IDLE_TIMEOUT_SECONDS,
    });
    request.auth = session ?? null;
  });
}

/** Route guard: returns the signed-in parent or rejects with 401. */
export function requireAuth(request: FastifyRequest): AuthContext {
  if (!request.auth) throw unauthenticated();
  return request.auth;
}
