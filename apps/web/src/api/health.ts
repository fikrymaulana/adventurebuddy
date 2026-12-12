import { readinessResponseSchema, type ReadinessResponse } from '@adventure-buddy/contracts';

/**
 * Fetches API readiness. Returns null when the API is unreachable or answers with something
 * that does not match the contract.
 */
export async function fetchReadiness(signal?: AbortSignal): Promise<ReadinessResponse | null> {
  try {
    const response = await fetch('/api/v1/health/ready', {
      headers: { accept: 'application/json' },
      ...(signal ? { signal } : {}),
    });
    const parsed = readinessResponseSchema.safeParse(await response.json());
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
