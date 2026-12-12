import { z } from 'zod';

/** Generic error body returned by the API. Never includes stack traces or internal details. */
export const apiErrorResponseSchema = z
  .object({
    error: z
      .object({
        code: z.string().min(1),
        message: z.string().min(1),
      })
      .strict(),
  })
  .strict();
export type ApiErrorResponse = z.infer<typeof apiErrorResponseSchema>;
