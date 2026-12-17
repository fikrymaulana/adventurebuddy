/**
 * Minimal Zod integration for Fastify: request validation, response serialisation and route
 * types. Written in-house rather than using fastify-type-provider-zod, which also requires
 * @fastify/swagger (see ADR 0005 Phase 3 notes). Add OpenAPI generation when it is needed.
 */
import type {
  FastifySchemaCompiler,
  FastifySerializerCompiler,
  FastifyTypeProvider,
} from 'fastify';
import type { z } from 'zod';

export interface ZodTypeProvider extends FastifyTypeProvider {
  validator: this['schema'] extends z.ZodType ? z.output<this['schema']> : unknown;
  serializer: this['schema'] extends z.ZodType ? z.input<this['schema']> : unknown;
}

class RequestValidationError extends Error {
  readonly statusCode = 400;
}

/** Parses params, query and body with the route's Zod schema. Details are never sent back. */
export const validatorCompiler: FastifySchemaCompiler<z.ZodType> =
  ({ schema }) =>
  (data) => {
    const result = schema.safeParse(data);
    return result.success
      ? { value: result.data }
      : { error: new RequestValidationError('invalid request') };
  };

/**
 * Validates every response against its contract before sending. A mismatch (for example an
 * extra server-only field) throws, so the client gets a generic 500 instead of leaked data.
 */
export const serializerCompiler: FastifySerializerCompiler<z.ZodType> =
  ({ schema }) =>
  (data) =>
    JSON.stringify(schema.parse(data));
