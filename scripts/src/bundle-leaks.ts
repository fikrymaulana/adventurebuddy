/** Shortest pack text checked: shorter labels ("Red", "Next") are too common to mean a leak. */
export const MIN_LEAK_LENGTH = 20;

/** Every display string in a pack.json document long enough to identify it. */
export function packStrings(pack: unknown): string[] {
  if (typeof pack !== 'object' || pack === null || !('strings' in pack)) return [];
  const tables = pack.strings;
  if (typeof tables !== 'object' || tables === null) return [];
  return Object.values(tables as Record<string, unknown>)
    .flatMap((table): unknown[] =>
      typeof table === 'object' && table !== null
        ? Object.values(table as Record<string, unknown>)
        : [],
    )
    .filter((value): value is string => typeof value === 'string')
    .filter((value) => value.length >= MIN_LEAK_LENGTH);
}

/** The pack strings found in a built file's text, JSON-escaped forms included. */
export function findLeaks(fileText: string, strings: readonly string[]): string[] {
  return strings.filter((text) => {
    const escaped = JSON.stringify(text).slice(1, -1);
    return fileText.includes(text) || fileText.includes(escaped);
  });
}
