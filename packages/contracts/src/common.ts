import { z } from 'zod';

/** Server-generated identifiers (UUIDv7 from PostgreSQL 18). */
export const idSchema = z.uuid();
export type Id = z.infer<typeof idSchema>;

/** ISO-8601 timestamp with offset, as serialised by the API. */
export const timestampSchema = z.iso.datetime({ offset: true });

/**
 * Lower-case identifiers used for content keys, categories and reward keys. Opaque to clients;
 * never free text supplied by a child.
 */
export const slugSchema = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[a-z0-9]+(?:[-_][a-z0-9]+)*$/);

export const PAGE_LIMIT_MAX = 100;

/** Query parameters for list endpoints. `cursor` is opaque and produced by the server. */
export const paginationQuerySchema = z
  .object({
    limit: z.coerce.number().int().min(1).max(PAGE_LIMIT_MAX).default(20),
    cursor: z.string().min(1).max(200).optional(),
  })
  .strict();
export type PaginationQuery = z.infer<typeof paginationQuerySchema>;

/** Wraps an item schema in the standard list envelope. */
export function paginatedSchema<Item extends z.ZodType>(item: Item) {
  return z
    .object({
      items: z.array(item),
      nextCursor: z.string().min(1).max(200).nullable(),
    })
    .strict();
}
