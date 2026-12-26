import { describe, expect, it } from 'vitest';
import { applyLexicon, lexiconSchema } from './lexicon.ts';

describe('applyLexicon', () => {
  it('replaces whole words and phrases only', () => {
    const lexicon = [{ word: 'Ember', say: 'Em-ber' }];
    expect(applyLexicon('Ember waves. Embers glow.', lexicon)).toBe('Em-ber waves. Embers glow.');
  });

  it('tries longer phrases first and never rewrites replaced text', () => {
    const lexicon = [
      { word: 'red', say: 'rouge' },
      { word: 'red ball', say: 'big red ball' },
    ];
    expect(applyLexicon('Find the red ball, then red.', lexicon)).toBe(
      'Find the big red ball, then rouge.',
    );
  });

  it('lets a voice lexicon win over the shared one', () => {
    const shared = [{ word: 'ZOOM', say: 'zoom' }];
    const voice = [{ word: 'ZOOM', say: 'zooooom' }];
    expect(applyLexicon('ZOOM!', shared, voice)).toBe('zooooom!');
  });

  it('treats lexicon words as text, not patterns', () => {
    expect(applyLexicon('a.b and axb', [{ word: 'a.b', say: 'dot' }])).toBe('dot and axb');
  });

  it('leaves text alone without a lexicon', () => {
    expect(applyLexicon('Hello.', undefined, [])).toBe('Hello.');
  });

  it('refuses the same word twice', () => {
    expect(
      lexiconSchema.safeParse([
        { word: 'a', say: 'b' },
        { word: 'a', say: 'c' },
      ]).success,
    ).toBe(false);
  });
});
