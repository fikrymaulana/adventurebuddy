import { apiErrorResponseSchema } from '@adventure-buddy/contracts';
import type { z } from 'zod';

export interface ApiFailure {
  ok: false;
  status: number;
  /** The server's error code, or `network_error` / `invalid_response` from this client. */
  code: string;
  /** Safe to show to a parent. */
  message: string;
  /** The whole error body, for contracts that add fields (e.g. a conflict's `current`). */
  body?: unknown;
}
export type ApiResult<T> = { ok: true; data: T } | ApiFailure;

const GENERIC_MESSAGE = 'Something went wrong. Please try again.';

interface RequestOptions<Schema extends z.ZodType | undefined> {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  body?: unknown;
  /** Contract for the success body. Omit for 204 responses. */
  schema?: Schema;
  signal?: AbortSignal;
}

/**
 * Calls the API on the same origin with the session cookie. Success bodies are checked against
 * their contract; anything unexpected becomes a failure rather than reaching the UI.
 */
export async function apiRequest<Schema extends z.ZodType | undefined = undefined>(
  path: string,
  options: RequestOptions<Schema> = {},
): Promise<ApiResult<Schema extends z.ZodType ? z.output<Schema> : undefined>> {
  type Data = Schema extends z.ZodType ? z.output<Schema> : undefined;
  const hasBody = options.body !== undefined;
  let response: Response;
  try {
    response = await fetch(path, {
      method: options.method ?? 'GET',
      credentials: 'same-origin',
      headers: {
        accept: 'application/json',
        // Only with a body: the API rejects an empty body labelled as JSON.
        ...(hasBody ? { 'content-type': 'application/json' } : {}),
      },
      ...(hasBody ? { body: JSON.stringify(options.body) } : {}),
      ...(options.signal ? { signal: options.signal } : {}),
    });
  } catch {
    return {
      ok: false,
      status: 0,
      code: 'network_error',
      message: 'Cannot reach Adventure Buddy. Check your connection and try again.',
    };
  }

  if (!response.ok) {
    const body: unknown = await response.json().catch(() => null);
    // Not strict: some error bodies carry extra contract fields, read by the caller.
    const parsed = apiErrorResponseSchema.loose().safeParse(body);
    return parsed.success
      ? { ok: false, status: response.status, ...parsed.data.error, body }
      : { ok: false, status: response.status, code: 'invalid_response', message: GENERIC_MESSAGE };
  }

  if (!options.schema) return { ok: true, data: undefined as Data };
  const parsed = options.schema.safeParse(await response.json().catch(() => null));
  return parsed.success
    ? { ok: true, data: parsed.data as Data }
    : { ok: false, status: response.status, code: 'invalid_response', message: GENERIC_MESSAGE };
}
