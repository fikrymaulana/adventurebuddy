import {
  changePasswordRequestSchema,
  currentUserResponseSchema,
  deleteAccountRequestSchema,
  loginRequestSchema,
  registerRequestSchema,
  type CurrentUserResponse,
} from '@adventure-buddy/contracts';
import {
  changePassword,
  createAuthSession,
  createUser,
  findActiveUserWithCredentialByEmail,
  findActiveUserWithCredentialById,
  revokeAuthSession,
  softDeleteUser,
  type Database,
} from '@adventure-buddy/database';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { getDummyHash, hashPassword, verifyPassword } from '../auth/password.ts';
import {
  clearSessionCookie,
  generateSessionToken,
  hashSessionToken,
  requireAuth,
  sessionExpiry,
  setSessionCookie,
  type SessionCookieOptions,
} from '../auth/session.ts';
import { ApiError, rateLimited } from '../errors.ts';
import type { ZodTypeProvider } from '../zod.ts';

export interface AuthRouteOptions extends SessionCookieOptions {
  db: Database;
}

const invalidCredentials = () =>
  new ApiError(401, 'invalid_credentials', 'That email and password do not match.');

/** Per-client-IP limit on credential endpoints (route config, checked before the body is read). */
const IP_LIMIT = { max: 20, timeWindow: '15 minutes' } as const;
/** Per-account limit, so one email cannot be guessed at from many IPs. */
const EMAIL_LIMIT = { max: 10, timeWindow: '15 minutes' } as const;

function toCurrentUser(user: { id: string; email: string; createdAt: Date }): CurrentUserResponse {
  return { id: user.id, email: user.email, createdAt: user.createdAt.toISOString() };
}

export function authRoutes(app: FastifyInstance, options: AuthRouteOptions): void {
  const { db } = options;
  const api = app.withTypeProvider<ZodTypeProvider>();

  /** Per-email limiter for one route; registration and login are counted separately. */
  function limitByEmail(route: string) {
    const limiter = app.createRateLimit({
      ...EMAIL_LIMIT,
      keyGenerator: (request) => {
        const body = request.body as { email?: unknown } | undefined;
        return `${route}:${typeof body?.email === 'string' ? body.email : ''}`;
      },
    });
    return async (request: FastifyRequest): Promise<void> => {
      const result = await limiter(request);
      if (!result.isAllowed && result.isExceeded) throw rateLimited();
    };
  }

  async function startSession(reply: FastifyReply, userId: string): Promise<void> {
    const token = generateSessionToken();
    await createAuthSession(db, {
      userId,
      tokenHash: hashSessionToken(token),
      expiresAt: sessionExpiry(),
    });
    setSessionCookie(reply, token, options);
  }

  api.post(
    '/api/v1/auth/register',
    {
      config: { rateLimit: IP_LIMIT },
      preHandler: limitByEmail('register'),
      schema: { body: registerRequestSchema, response: { 201: currentUserResponseSchema } },
    },
    async (request, reply) => {
      const passwordHash = await hashPassword(request.body.password);
      const result = await createUser(db, { email: request.body.email, passwordHash });
      if (!result.ok) {
        throw new ApiError(409, 'email_taken', 'An account with that email already exists.');
      }
      await startSession(reply, result.user.id);
      return reply.code(201).send(toCurrentUser(result.user));
    },
  );

  api.post(
    '/api/v1/auth/login',
    {
      config: { rateLimit: IP_LIMIT },
      preHandler: limitByEmail('login'),
      schema: { body: loginRequestSchema, response: { 200: currentUserResponseSchema } },
    },
    async (request, reply) => {
      const user = await findActiveUserWithCredentialByEmail(db, request.body.email);
      // Always run one hash so unknown emails take as long as wrong passwords.
      const valid = await verifyPassword(
        request.body.password,
        user?.passwordHash ?? (await getDummyHash()),
      );
      if (!user || !valid) throw invalidCredentials();

      // A new token on every login; end any session this browser already had.
      if (request.auth) await revokeAuthSession(db, request.auth.sessionId);
      await startSession(reply, user.id);
      return toCurrentUser(user);
    },
  );

  api.post('/api/v1/auth/logout', async (request, reply) => {
    if (request.auth) await revokeAuthSession(db, request.auth.sessionId);
    clearSessionCookie(reply, options);
    return reply.code(204).send();
  });

  api.get(
    '/api/v1/auth/me',
    { schema: { response: { 200: currentUserResponseSchema } } },
    (request) => {
      const auth = requireAuth(request);
      return toCurrentUser({ id: auth.userId, email: auth.email, createdAt: auth.userCreatedAt });
    },
  );

  /** Re-authenticates the signed-in parent with their current password. */
  async function confirmPassword(request: FastifyRequest, password: string) {
    const auth = requireAuth(request);
    const user = await findActiveUserWithCredentialById(db, auth.userId);
    if (!user || !(await verifyPassword(password, user.passwordHash))) throw invalidCredentials();
    return user;
  }

  api.post(
    '/api/v1/auth/password',
    {
      config: { rateLimit: IP_LIMIT },
      schema: { body: changePasswordRequestSchema, response: { 204: z.undefined() } },
    },
    async (request, reply) => {
      const user = await confirmPassword(request, request.body.currentPassword);
      const token = generateSessionToken();
      const result = await changePassword(db, {
        userId: user.id,
        passwordHash: await hashPassword(request.body.newPassword),
        newTokenHash: hashSessionToken(token),
        expiresAt: sessionExpiry(),
      });
      if (!result) throw invalidCredentials();
      setSessionCookie(reply, token, options);
      return reply.code(204).send();
    },
  );

  api.delete(
    '/api/v1/account',
    {
      config: { rateLimit: IP_LIMIT },
      schema: { body: deleteAccountRequestSchema, response: { 204: z.undefined() } },
    },
    async (request, reply) => {
      const user = await confirmPassword(request, request.body.currentPassword);
      await softDeleteUser(db, user.id);
      clearSessionCookie(reply, options);
      return reply.code(204).send();
    },
  );
}
