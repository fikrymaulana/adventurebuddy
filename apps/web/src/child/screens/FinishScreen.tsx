import type { Interaction } from '@adventure-buddy/contracts';
import type { RefObject } from 'react';
import { Celebration } from '../components/Celebration.tsx';
import { CharacterCompanion } from '../components/CharacterCompanion.tsx';
import { ChildButton } from '../components/ChildButton.tsx';
import { HearAgain } from '../components/HearAgain.tsx';
import { storyText } from '../styles.ts';
import type { StepAudio } from '../useStepAudio.ts';

/** The adventure is complete: a celebration, not a report. */
export function FinishScreen({
  interaction,
  audio,
  muted,
  headingRef,
  onAgain,
}: {
  interaction: Extract<Interaction, { type: 'completion' }>;
  audio: StepAudio;
  muted: boolean;
  headingRef: RefObject<HTMLHeadingElement | null>;
  onAgain: () => void;
}) {
  return (
    <>
      <Celebration />
      <p className="ab-title ab-pop text-5xl leading-tight font-black text-orange-950 sm:text-6xl">
        You Saved the Day!
      </p>
      <CharacterCompanion mood="celebrating" size="lg" />
      {interaction.image && (
        <img
          src={interaction.image.url}
          alt={interaction.image.alt}
          className="max-h-40 rounded-3xl object-contain"
        />
      )}
      <h2 ref={headingRef} tabIndex={-1} className={`${storyText} text-orange-950`}>
        {interaction.text}
      </h2>
      <HearAgain audio={audio} muted={muted} />
      <ChildButton pinned onClick={onAgain}>
        Another Adventure!
      </ChildButton>
    </>
  );
}
