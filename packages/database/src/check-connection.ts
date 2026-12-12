export interface Queryable {
  query(sql: string): Promise<unknown>;
}

/**
 * Returns true when the database answers `SELECT 1` within `timeoutMs`.
 * Never throws and never exposes connection details.
 */
export async function checkConnection(db: Queryable, timeoutMs = 2_000): Promise<boolean> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<false>((resolve) => {
    timer = setTimeout(() => {
      resolve(false);
    }, timeoutMs);
  });
  const probe = db.query('SELECT 1').then(
    () => true,
    () => false,
  );
  try {
    return await Promise.race([probe, timeout]);
  } finally {
    clearTimeout(timer);
  }
}
