import type { Interaction } from '@adventure-buddy/contracts';
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { CharacterCompanion } from './CharacterCompanion.tsx';
import { CHARACTER_MOODS, moodFor } from './mood.ts';

afterEach(cleanup);

const dialogue = (expression?: string): Interaction => ({
  type: 'dialogue',
  text: 'Hi',
  continueLabel: 'Go',
  ...(expression ? { character: { displayName: 'Guide', expression } } : {}),
});

describe('companion', () => {
  it('follows the content, talks while sound plays, and celebrates at the end', () => {
    expect(moodFor(dialogue('curious'), false)).toBe('curious');
    expect(moodFor(dialogue('curious'), true)).toBe('speaking');
    expect(moodFor(dialogue('some-new-expression'), false)).toBe('happy');
    expect(moodFor({ type: 'completion', text: 'Done' }, true)).toBe('celebrating');
  });

  it('is a visibly different drawing in every mood, so it works without motion', () => {
    const { container, rerender } = render(<CharacterCompanion mood="idle" />);
    const drawings = CHARACTER_MOODS.map((mood) => {
      rerender(<CharacterCompanion mood={mood} />);
      // Reuse the same gradient ID and ignore animation classes when comparing poses.
      const drawing = container.querySelector('svg')?.cloneNode(true) as SVGElement;
      drawing.querySelectorAll('[class]').forEach((element) => {
        element.removeAttribute('class');
      });
      return drawing.innerHTML;
    });
    expect(new Set(drawings).size).toBe(CHARACTER_MOODS.length);
  });
});
