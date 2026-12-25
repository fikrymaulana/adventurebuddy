import { expect, it } from 'vitest';
import { pickGuest } from '../src/routes/guest.ts';
import { loadConfig } from '../src/config.ts';

it('omits the previous adventure whenever more than one is eligible', () => {
  const rows = Array.from({ length: 9 }, (_, i) => ({ id: String(i) }));
  for (const row of rows) {
    expect(pickGuest(rows, row.id)?.id).not.toBe(row.id);
    expect(pickGuest([row], row.id)).toEqual(row);
  }
  expect(pickGuest<{ id: string }>([])).toBeUndefined();
  expect(pickGuest([{ id: 'a' }, { id: 'b' }], 'a')).toEqual({ id: 'b' });
});
it('requires an explicit list of content checksums for custom guest packs', () => {
  const env = { DATABASE_URL: 'postgres://localhost/test' };
  expect(() => loadConfig({ ...env, GUEST_PACK_CHECKSUMS: '*' })).toThrow(/GUEST_PACK_CHECKSUMS/);
  const hash = 'b'.repeat(64);
  expect(loadConfig({ ...env, GUEST_PACK_CHECKSUMS: hash }).guestChecksums).toEqual([hash]);
});
