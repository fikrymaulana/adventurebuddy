import { readFileSync } from 'node:fs';

/** The public demo pack as raw JSON, for tests. A fresh copy each call, safe to mutate. */
export function demoPackJson(): Record<string, unknown> {
  const url = new URL('../../../examples/demo-content/colour-hunt/pack.json', import.meta.url);
  return JSON.parse(readFileSync(url, 'utf8')) as Record<string, unknown>;
}
