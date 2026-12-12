import { z } from 'zod';

/** `GET /api/v1/health/live` — the process is up and serving requests. */
export const livenessResponseSchema = z
  .object({
    status: z.literal('ok'),
  })
  .strict();
export type LivenessResponse = z.infer<typeof livenessResponseSchema>;

export const dependencyStatusSchema = z.enum(['ok', 'unavailable']);
export type DependencyStatus = z.infer<typeof dependencyStatusSchema>;

/**
 * `GET /api/v1/health/ready` — the API can serve traffic (dependencies reachable).
 * Deliberately contains no error details, hostnames, or versions.
 */
export const readinessResponseSchema = z
  .object({
    status: z.enum(['ready', 'not_ready']),
    checks: z
      .object({
        database: dependencyStatusSchema,
      })
      .strict(),
  })
  .strict();
export type ReadinessResponse = z.infer<typeof readinessResponseSchema>;
