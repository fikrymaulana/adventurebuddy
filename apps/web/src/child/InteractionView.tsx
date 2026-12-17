import type { AdventureCommand, Interaction } from '@adventure-buddy/contracts';
import type { RefObject } from 'react';
import { primaryBig, secondaryBig } from './styles.ts';

type Activity = Extract<Interaction, { type: 'physical_activity' | 'observation' }>;

const SUPERVISION_TEXT = {
  adult_nearby: 'A grown-up stays nearby.',
  adult_participates: 'A grown-up joins in.',
} as const;
const SETTING_TEXT = { indoor: 'Indoors', outdoor: 'Outdoors', either: 'Indoors or outdoors' };
const INTENSITY_TEXT = { calm: 'Calm', light: 'Light movement', active: 'Active movement' };

interface Props {
  interaction: Interaction;
  busy: boolean;
  onCommand: (command: AdventureCommand) => void;
  /** Receives focus when the step changes, so screen readers announce the new step. */
  headingRef: RefObject<HTMLHeadingElement | null>;
}

/** Renders one step. Every action is a large button: touch alone completes an adventure. */
export function InteractionView({ interaction, busy, onCommand, headingRef }: Props) {
  const main = mainText(interaction);
  return (
    <article className="ab-step-enter flex w-full max-w-2xl flex-col items-center gap-6">
      {interaction.character && (
        <div className="flex flex-col items-center gap-2">
          {interaction.character.portrait && (
            <img
              src={interaction.character.portrait.url}
              alt={interaction.character.portrait.alt}
              className="h-32 w-32 rounded-full object-cover"
            />
          )}
          <p className="rounded-full bg-sky-100 px-4 py-1 text-lg font-semibold text-sky-900">
            {interaction.character.displayName}
          </p>
        </div>
      )}
      {interaction.image && (
        <img
          src={interaction.image.url}
          alt={interaction.image.alt}
          className="max-h-64 rounded-2xl object-contain"
        />
      )}
      <h2
        ref={headingRef}
        tabIndex={-1}
        className="text-3xl leading-snug font-bold text-balance focus:outline-none"
      >
        {main}
      </h2>
      <Actions interaction={interaction} busy={busy} onCommand={onCommand} />
    </article>
  );
}

function mainText(interaction: Interaction): string {
  switch (interaction.type) {
    case 'dialogue':
    case 'reward':
    case 'completion':
      return interaction.text;
    case 'physical_activity':
      return interaction.instructions;
    default:
      return interaction.prompt;
  }
}

function Actions({ interaction, busy, onCommand }: Omit<Props, 'headingRef'>) {
  switch (interaction.type) {
    case 'dialogue':
    case 'reward':
      return (
        <div className="flex w-full max-w-md flex-col gap-4">
          {interaction.type === 'reward' && (
            <p aria-hidden="true" className="ab-pop text-7xl">
              ★
            </p>
          )}
          <button
            type="button"
            className={primaryBig}
            disabled={busy}
            onClick={() => {
              onCommand({ command: 'continue' });
            }}
          >
            {interaction.continueLabel}
          </button>
        </div>
      );
    case 'choice':
      return (
        <OptionGrid
          label={interaction.prompt}
          options={interaction.options}
          busy={busy}
          onPick={(key) => {
            onCommand({ command: 'choice_selected', choiceKey: key });
          }}
        />
      );
    case 'question':
      return (
        <div className="flex w-full flex-col gap-4">
          {interaction.retryMessage && (
            <p
              role="status"
              className="rounded-2xl bg-amber-100 px-4 py-3 text-xl font-semibold text-amber-950"
            >
              {interaction.retryMessage}
            </p>
          )}
          <OptionGrid
            label={interaction.prompt}
            options={interaction.answers}
            busy={busy}
            onPick={(key) => {
              onCommand({ command: 'answer_selected', answerKey: key });
            }}
          />
        </div>
      );
    case 'physical_activity':
    case 'observation':
      return <ActivityActions activity={interaction} busy={busy} onCommand={onCommand} />;
    case 'completion':
      return null;
  }
}

function OptionGrid({
  label,
  options,
  busy,
  onPick,
}: {
  label: string;
  options: { key: string; label: string; image?: { url: string; alt: string } | undefined }[];
  busy: boolean;
  onPick: (key: string) => void;
}) {
  return (
    <div role="group" aria-label={label} className="grid w-full gap-4 sm:grid-cols-2">
      {options.map((option) => (
        <button
          key={option.key}
          type="button"
          className={`${secondaryBig} flex flex-col items-center gap-2`}
          disabled={busy}
          onClick={() => {
            onPick(option.key);
          }}
        >
          {option.image && (
            <img src={option.image.url} alt="" className="h-24 w-24 object-contain" />
          )}
          {option.label}
        </button>
      ))}
    </div>
  );
}

function ActivityActions({
  activity,
  busy,
  onCommand,
}: {
  activity: Activity;
  busy: boolean;
  onCommand: (command: AdventureCommand) => void;
}) {
  const { safety } = activity;
  return (
    <div className="flex w-full max-w-md flex-col gap-4">
      <p className="rounded-2xl bg-rose-50 px-4 py-3 text-lg text-rose-950">
        <span className="font-bold">Stop any time: </span>
        {safety.stopInstruction}
      </p>
      {safety.accessibilityAlternative && (
        <p className="rounded-2xl bg-sky-50 px-4 py-3 text-lg text-sky-950">
          <span className="font-bold">Another way: </span>
          {safety.accessibilityAlternative}
        </p>
      )}
      <button
        type="button"
        className={primaryBig}
        disabled={busy}
        onClick={() => {
          onCommand(
            activity.type === 'observation'
              ? { command: 'observation_done' }
              : { command: 'activity_completed', activityKey: activity.activityKey },
          );
        }}
      >
        {activity.doneLabel}
      </button>
      <button
        type="button"
        className={secondaryBig}
        disabled={busy}
        onClick={() => {
          onCommand({ command: 'activity_skipped', activityKey: activity.activityKey });
        }}
      >
        {activity.skipLabel}
      </button>
      <details className="rounded-2xl bg-white px-4 py-3 text-left text-base text-slate-800 shadow-sm">
        <summary className="min-h-10 cursor-pointer font-semibold">For grown-ups</summary>
        <div className="mt-2 flex flex-col gap-1">
          <p>{safety.parentNote}</p>
          <p>
            {SUPERVISION_TEXT[safety.supervisionLevel]} {SETTING_TEXT[safety.setting]}.{' '}
            {INTENSITY_TEXT[safety.intensity]}.
          </p>
          {safety.materials.length > 0 && <p>You will need: {safety.materials.join(', ')}.</p>}
        </div>
      </details>
    </div>
  );
}
