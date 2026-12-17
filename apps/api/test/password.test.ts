import { describe, expect, it } from 'vitest';
import { getDummyHash, hashPassword, verifyPassword } from '../src/auth/password.ts';

describe('password hashing', () => {
  it('produces a salted argon2id PHC string that verifies', async () => {
    const first = await hashPassword('correct horse battery');
    const second = await hashPassword('correct horse battery');
    expect(first).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    expect(first).not.toBe(second);
    await expect(verifyPassword('correct horse battery', first)).resolves.toBe(true);
    await expect(verifyPassword('correct horse batterY', first)).resolves.toBe(false);
  });

  it.each(['', 'plain-text', '$argon2i$v=19$m=19456,t=2,p=1$abc$def', '$bcrypt$...'])(
    'rejects a malformed stored hash %j without throwing',
    async (stored) => {
      await expect(verifyPassword('anything', stored)).resolves.toBe(false);
    },
  );

  it('keeps a reusable dummy hash for unknown accounts', async () => {
    const dummy = await getDummyHash();
    expect(await getDummyHash()).toBe(dummy);
    await expect(verifyPassword('anything', dummy)).resolves.toBe(false);
  });
});
