import type { Interaction } from '@adventure-buddy/contracts';
import { CharacterCompanion } from '../components/CharacterCompanion.tsx';
import { ChildButton } from '../components/ChildButton.tsx';
import { HearAgain } from '../components/HearAgain.tsx';
import { moodFor } from '../components/mood.ts';
import { SpeechBubble } from '../components/SpeechBubble.tsx';
import { storyText } from '../styles.ts';
import type { StepProps } from './StoryScreen.tsx';

/** The companion asks; the child picks one of a few big answers. */
export function ChoiceScreen({
  interaction,
  busy,
  audio,
  muted,
  onCommand,
  headingRef,
}: StepProps<Extract<Interaction, { type: 'choice' | 'question' }>>) {
  const options = interaction.type === 'choice' ? interaction.options : interaction.answers;
  return (
    <>
      <SpeechBubble character={interaction.character}>
        {interaction.image && (
          <img
            src={interaction.image.url}
            alt={interaction.image.alt}
            className="mx-auto mb-3 max-h-40 rounded-2xl object-contain"
          />
        )}
        <h2 ref={headingRef} tabIndex={-1} className={storyText}>
          {interaction.prompt}
        </h2>
        {interaction.type === 'question' && interaction.retryMessage && (
          <p
            role="status"
            className="mt-3 rounded-2xl bg-amber-100 px-4 py-3 text-lg font-semibold text-amber-950"
          >
            {interaction.retryMessage}
          </p>
        )}
      </SpeechBubble>
      <CharacterCompanion mood={moodFor(interaction, audio.state === 'playing')} size="sm" />
      <HearAgain audio={audio} muted={muted} />
      <div
        role="group"
        aria-label={interaction.prompt}
        className="grid w-full auto-rows-fr gap-4 sm:grid-cols-2"
      >
        {options.map((option) => (
          <ChildButton
            key={option.key}
            look="plain"
            className="flex flex-col items-center justify-center gap-2"
            disabled={busy}
            onClick={() => {
              onCommand(
                interaction.type === 'choice'
                  ? { command: 'choice_selected', choiceKey: option.key }
                  : { command: 'answer_selected', answerKey: option.key },
              );
            }}
          >
            {option.image && (
              <img src={option.image.url} alt="" className="h-24 w-24 object-contain" />
            )}
            {option.label}
          </ChildButton>
        ))}
      </div>
    </>
  );
}
