import type { AdventureCommand, AdventureSummary, Interaction } from '@adventure-buddy/contracts';
import type { RefObject } from 'react';
import { CharacterCompanion } from '../components/CharacterCompanion.tsx';
import { ChildButton } from '../components/ChildButton.tsx';
import { HearAgain } from '../components/HearAgain.tsx';
import { moodFor } from '../components/mood.ts';
import { SpeechBubble } from '../components/SpeechBubble.tsx';
import { SETTING_TEXT, SUPERVISION_TEXT } from '../safety-text.ts';
import { storyText } from '../styles.ts';
import type { StepAudio } from '../useStepAudio.ts';

export interface StepProps<Step extends Interaction = Interaction> {
  interaction: Step;
  busy: boolean;
  audio: StepAudio;
  muted: boolean;
  onCommand: (command: AdventureCommand) => void;
  /** Receives focus when the step changes, so screen readers announce the new step. */
  headingRef: RefObject<HTMLHeadingElement | null>;
}

/** The companion tells the story, or hands over a reward. */
export function StoryScreen({
  interaction,
  busy,
  audio,
  muted,
  onCommand,
  headingRef,
  adventure,
}: StepProps<Extract<Interaction, { type: 'dialogue' | 'reward' }>> & {
  /** Set on an adventure's first step only. */
  adventure: AdventureSummary | undefined;
}) {
  return (
    <>
      {adventure && (
        <p className="ab-title text-3xl font-black text-teal-950 sm:text-4xl">{adventure.title}</p>
      )}
      <SpeechBubble character={interaction.character}>
        <h2 ref={headingRef} tabIndex={-1} className={storyText}>
          {interaction.text}
        </h2>
      </SpeechBubble>
      {interaction.image && (
        <img
          src={interaction.image.url}
          alt={interaction.image.alt}
          className="max-h-48 rounded-3xl object-contain"
        />
      )}
      <div className="ab-beside relative">
        <CharacterCompanion mood={moodFor(interaction, audio.state === 'playing')} />
        {interaction.type === 'reward' && (
          <span aria-hidden="true" className="ab-pop absolute -top-4 -right-6 text-6xl">
            ⭐
          </span>
        )}
      </div>
      <HearAgain audio={audio} muted={muted} />
      <ChildButton
        pinned
        busy={busy}
        disabled={busy}
        onClick={() => {
          onCommand({ command: 'continue' });
        }}
      >
        {interaction.continueLabel}
      </ChildButton>
      {adventure && (
        <p className="text-base font-semibold text-slate-800">
          <span className="font-bold">For grown-ups: </span>
          {SUPERVISION_TEXT[adventure.supervisionLevel]} {SETTING_TEXT[adventure.setting]}. About{' '}
          {String(adventure.estimatedMinutes)} minutes.
        </p>
      )}
    </>
  );
}
