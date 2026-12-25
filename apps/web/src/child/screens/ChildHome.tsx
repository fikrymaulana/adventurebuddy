import { CharacterCompanion } from '../components/CharacterCompanion.tsx';
import { ChildButton } from '../components/ChildButton.tsx';
import { ChildScreen } from '../components/ChildScreen.tsx';
import type { CharacterMood } from '../components/mood.ts';
import { HoldToExit } from '../HoldToExit.tsx';
import { useStepAudio } from '../useStepAudio.ts';

interface Props {
  /** An unfinished adventure can be carried on. */
  canResume: boolean;
  busy: boolean;
  /** Something a grown-up may need to help with. */
  problem: string | null;
  voiceEnabled: boolean;
  onBored: () => void;
  onResume: () => void;
  onExit: () => void;
  exitLabel?: string;
}

/** The child's first screen: the companion and one big button. */
export function ChildHome({
  canResume,
  busy,
  problem,
  voiceEnabled,
  onBored,
  onResume,
  onExit,
  exitLabel,
}: Props) {
  const greeting = canResume ? 'Welcome back! Shall we keep going?' : 'Ready for an adventure?';
  const audio = useStepAudio(
    { url: undefined, text: busy ? '' : (problem ?? greeting) },
    { autoplay: voiceEnabled, muted: false },
  );
  const mood: CharacterMood = busy
    ? 'excited'
    : audio.state === 'playing'
      ? 'speaking'
      : problem
        ? 'curious'
        : 'happy';

  return (
    <ChildScreen
      theme="home"
      step
      footer={<HoldToExit onExit={onExit} {...(exitLabel ? { label: exitLabel } : {})} />}
    >
      <h1 className="ab-title text-5xl leading-tight font-black tracking-tight text-indigo-950 sm:text-6xl">
        <span>Adventure</span> <span>Buddy</span>
      </h1>
      {busy ? (
        <p role="status" className="text-2xl font-bold text-indigo-950">
          Finding an adventure
          <span aria-hidden="true" className="ab-dots ml-3 inline-flex gap-2">
            {[0, 1, 2].map((dot) => (
              <span key={dot} className="h-3 w-3 rounded-full bg-indigo-950" />
            ))}
          </span>
        </p>
      ) : problem ? (
        <p role="alert" className="rounded-3xl bg-white px-5 py-4 text-xl font-bold">
          {problem}
        </p>
      ) : (
        <p className="text-xl font-bold text-sky-950">{greeting}</p>
      )}

      {audio.available ? (
        <button
          type="button"
          aria-label="Hear the greeting"
          onClick={audio.replay}
          className="ab-beside rounded-full focus:outline-none focus-visible:ring-4 focus-visible:ring-sky-900"
        >
          <CharacterCompanion mood={mood} size="lg" />
        </button>
      ) : (
        <CharacterCompanion mood={mood} size="lg" />
      )}

      {canResume ? (
        <>
          <ChildButton pinned className="text-4xl" busy={busy} disabled={busy} onClick={onResume}>
            Keep going!
          </ChildButton>
          <ChildButton look="plain" disabled={busy} onClick={onBored}>
            Something new
          </ChildButton>
        </>
      ) : (
        <ChildButton pinned className="py-6 text-4xl" busy={busy} disabled={busy} onClick={onBored}>
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            className="mr-3 inline-block size-7 align-[-.06em]"
            fill="currentColor"
          >
            <path d="M4 4Q4 1 7 2L21 10Q24 12 21 14L7 22Q4 23 4 20Z" />
          </svg>
          I&apos;m Bored!
        </ChildButton>
      )}
    </ChildScreen>
  );
}
