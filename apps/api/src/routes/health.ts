import {
  livenessResponseSchema,
  readinessResponseSchema,
  type LivenessResponse,
  type ReadinessResponse,
} from '@adventure-buddy/contracts';
import type { FastifyInstance } from 'fastify';

export interface HealthRouteOptions {
  /** Resolves true when the database is reachable. May reject; treated as unavailable. */
  checkDatabase: () => Promise<boolean>;
}

export function healthRoutes(app: FastifyInstance, options: HealthRouteOptions): void {
  app.get('/api/v1/health/live', (): LivenessResponse =>
    livenessResponseSchema.parse({ status: 'ok' }),
  );

  app.get('/api/v1/health/ready', async (_request, reply): Promise<ReadinessResponse> => {
    const databaseOk = await options.checkDatabase().catch(() => false);
    const body = readinessResponseSchema.parse({
      status: databaseOk ? 'ready' : 'not_ready',
      checks: { database: databaseOk ? 'ok' : 'unavailable' },
    });
    void reply.code(databaseOk ? 200 : 503);
    return body;
  });
}
