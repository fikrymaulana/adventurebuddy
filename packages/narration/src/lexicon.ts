import { z } from 'zod';

/**
 * A pronunciation lexicon (ADR 0010 §3, step 2): whole words or phrases said differently, for
 * names, numbers and sound effects. Plain data, never patterns or code.
 */
export const lexiconSchema = z
  .array(
    z
      .object({
        /** Matched as a whole word or phrase, case-sensitively. */
        word: z.string().trim().min(1).max(100),
        say: z.string().trim().min(1).max(200),
      })
      .strict(),
  )
  .max(500)
  .superRefine((entries, context) => {
    const seen = new Set<string>();
    entries.forEach((entry, index) => {
      if (seen.has(entry.word)) {
        context.addIssue({
          code: 'custom',
          path: [index, 'word'],
          message: `"${entry.word}" is listed twice`,
        });
      }
      seen.add(entry.word);
    });
  });
export type Lexicon = z.infer<typeof lexiconSchema>;

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Rewrites the text the engine hears. Later lexicons win for the same word, so a voice's own
 * entries override the shared ones. Longer phrases are tried first, and replaced text is never
 * matched again.
 */
export function applyLexicon(text: string, ...lexicons: readonly (Lexicon | undefined)[]): string {
  const say = new Map<string, string>();
  for (const lexicon of lexicons) for (const entry of lexicon ?? []) say.set(entry.word, entry.say);
  if (say.size === 0) return text;
  const words = [...say.keys()].sort((a, b) => b.length - a.length).map(escape);
  const pattern = new RegExp(`(?<![\\p{L}\\p{N}])(?:${words.join('|')})(?![\\p{L}\\p{N}])`, 'gu');
  return text.replace(pattern, (match) => say.get(match) ?? match);
}
