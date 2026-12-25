import type { Interaction } from '@adventure-buddy/contracts';
import { CharacterCompanion } from '../components/CharacterCompanion.tsx';
import { ChildButton } from '../components/ChildButton.tsx';
import { HearAgain } from '../components/HearAgain.tsx';
import { MissionTrail } from '../components/MissionTrail.tsx';
import { moodFor } from '../components/mood.ts';
import { NameTag } from '../components/SpeechBubble.tsx';
import { INTENSITY_TEXT, SETTING_TEXT, SUPERVISION_TEXT } from '../safety-text.ts';
import type { StepProps } from './StoryScreen.tsx';

type Activity = Extract<Interaction, { type: 'physical_activity' | 'observation' }>;

/** One real-world mission: what to do, and one big button for when it is done. */
export function MissionScreen({
  interaction,
  busy,
  audio,
  muted,
  onCommand,
  headingRef,
  missionNumber,
}: StepProps<Activity> & { missionNumber: number }) {
  const { safety } = interaction;
  return (
    <>
      <div className="ab-unwrap flex w-full flex-col items-center">
        <CharacterCompanion mood={moodFor(interaction, audio.state === 'playing')} size="sm" />
        {/* The companion stands on the card. */}
        <div className="ab-card -mt-3 w-full rounded-[2rem] border-b-4 border-amber-200 bg-white p-4 shadow-lg sm:p-5">
          <MissionTrail number={missionNumber} />
          {interaction.character && <NameTag character={interaction.character} />}
          {interaction.image ? (
            <img
              src={interaction.image.url}
              alt={interaction.image.alt}
              className="mx-auto mb-3 max-h-44 rounded-2xl object-contain"
            />
          ) : (
            <p aria-hidden="true" className="my-1 text-4xl leading-none short:hidden">
              {interaction.type === 'observation' ? '👀' : '👣'}
            </p>
          )}
          <h2
            ref={headingRef}
            tabIndex={-1}
            className="text-2xl leading-snug font-black text-balance focus:outline-none sm:text-3xl sm:leading-snug"
          >
            {interaction.type === 'observation' ? interaction.prompt : interaction.instructions}
          </h2>
        </div>
      </div>
      <HearAgain audio={audio} muted={muted} />
      <ChildButton
        pinned
        look="done"
        busy={busy}
        disabled={busy}
        onClick={() => {
          onCommand(
            interaction.type === 'observation'
              ? { command: 'observation_done' }
              : { command: 'activity_completed', activityKey: interaction.activityKey },
          );
        }}
      >
        <span aria-hidden="true">✓ </span>
        {interaction.doneLabel}
      </ChildButton>
      <button
        type="button"
        disabled={busy}
        className="min-h-12 rounded-full bg-white/60 px-6 text-lg font-bold text-slate-900 focus:outline-none focus-visible:ring-4 focus-visible:ring-sky-900 disabled:opacity-60"
        onClick={() => {
          onCommand({ command: 'activity_skipped', activityKey: interaction.activityKey });
        }}
      >
        <span aria-hidden="true">↷ </span>
        {interaction.skipLabel}
      </button>
      <div className="flex w-full flex-col gap-2 rounded-3xl bg-white/85 p-4 text-left text-base">
        <p>
          <span aria-hidden="true">✋ </span>
          <span className="font-bold">Stop any time: </span>
          {safety.stopInstruction}
        </p>
        {safety.accessibilityAlternative && (
          <p>
            <span aria-hidden="true">💡 </span>
            <span className="font-bold">Another way: </span>
            {safety.accessibilityAlternative}
          </p>
        )}
        <details>
          <summary className="min-h-10 cursor-pointer pt-2 font-semibold">For grown-ups</summary>
          <div className="mt-1 flex flex-col gap-1">
            <p>{safety.parentNote}</p>
            <p>
              {SUPERVISION_TEXT[safety.supervisionLevel]} {SETTING_TEXT[safety.setting]}.{' '}
              {INTENSITY_TEXT[safety.intensity]}.
            </p>
            {safety.materials.length > 0 && <p>You will need: {safety.materials.join(', ')}.</p>}
          </div>
        </details>
      </div>
    </>
  );
}
