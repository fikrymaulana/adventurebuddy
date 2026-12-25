import { eq, lt } from 'drizzle-orm';
import type { Database, Transaction } from '../client.ts';
import { guestSessions } from '../schema/guests.ts';

export async function withGuest<T>(
  db: Database,
  tokenHash: string,
  now: Date,
  run: (
    snapshot: unknown,
    tx: Transaction,
  ) => Promise<{ result: T; save?: { snapshot: object; expiresAt: Date } }>,
) {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(guestSessions)
      .where(eq(guestSessions.tokenHash, tokenHash))
      .for('update');
    const { result, save } = await run(row && row.expiresAt > now ? row.snapshot : undefined, tx);
    if (save) {
      if (!row) await tx.delete(guestSessions).where(lt(guestSessions.expiresAt, now));
      await tx
        .insert(guestSessions)
        .values({ tokenHash, ...save })
        .onConflictDoUpdate({ target: guestSessions.tokenHash, set: save });
    }
    return result;
  });
}
