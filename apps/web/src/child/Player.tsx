import type { AdventureCommand, AdventureSummary, SessionView } from '@adventure-buddy/contracts';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  conflictView,
  getSession,
  newPendingCommand,
  sendCommand,
  type PendingCommand,
} from '../api/adventures.ts';
import { useOnline, useOnReconnect } from '../pwa/online.ts';
import { CharacterCompanion } from './components/CharacterCompanion.tsx';
import { ChildButton } from './components/ChildButton.tsx';
import { ChildScreen } from './components/ChildScreen.tsx';
import { forgetSession, rememberMissions } from './device.ts';
import { missionKey, spokenText, themeFor } from './interaction.ts';
import { HoldToExit } from './HoldToExit.tsx';
import { InteractionView } from './InteractionView.tsx';
import { controlButton } from './styles.ts';
import { useStepAudio } from './useStepAudio.ts';

interface Props {
  initial: SessionView;
  guest?: boolean;
  onParent?: () => void;
  voiceEnabled: boolean;
  /** The adventure's catalogue entry, shown on its first step. */
  adventure?: AdventureSummary | undefined;
  /** Missions this device already showed in the session, when resuming. */
  earlierMissions?: string[];
  /** Back to the child home (never to parent controls). */
  onLeave: () => void;
}

/** Adds the mission the server just returned, if it is a new one. */
function withMission(missions: string[], view: SessionView): string[] {
  const key = missionKey(view.step?.interaction);
  return key === undefined || missions.includes(key) ? missions : [...missions, key];
}

/**
 * The full-screen player. It only ever shows the step the server returned: commands are intent,
 * and the server's answer (or its current view, after a conflict) replaces local state.
 */
export function Player({
  guest = false,
  onParent,
  initial,
  voiceEnabled,
  adventure,
  earlierMissions = [],
  onLeave,
}: Props) {
  const [view, setView] = useState(initial);
  const [missions, setMissions] = useState(() => withMission(earlierMissions, initial));
  const show = useCallback((next: SessionView) => {
    setView(next);
    setMissions((seen) => withMission(seen, next));
  }, []);
  const [busy, setBusy] = useState(false);
  /** A command whose answer never arrived; retrying resends it with the same key. */
  const [unsent, setUnsent] = useState<PendingCommand | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [confirmingStop, setConfirmingStop] = useState(false);
  const [muted, setMuted] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const online = useOnline();
  // A player only ever shows one session.
  const sessionId = initial.session.id;
  /** Idempotency keys already resent automatically: each lost command is resent once (ADR 0008). */
  const autoRetried = useRef(new Set<string>());
  /** Set from the first tap until the answer, so a second tap never sends a second command. */
  const inFlight = useRef(false);

  const step = view.step;
  const paused = view.session.status === 'paused';
  const ended = step === null || (view.session.status !== 'active' && !paused);
  const audio = useStepAudio(
    {
      url: step?.interaction.audio?.url,
      text: step && !paused ? spokenText(step.interaction) : '',
    },
    { autoplay: voiceEnabled, muted },
  );

  useEffect(() => {
    if (guest) return;
    if (ended) forgetSession();
    else rememberMissions(sessionId, missions);
  }, [ended, sessionId, missions, guest]);

  useEffect(() => {
    // A new step starts at its top, even if the last one was scrolled.
    headingRef.current?.focus({ preventScroll: true });
    window.scrollTo({ top: 0 });
  }, [view.session.sessionVersion]);

  const submit = useCallback(
    async (pending: PendingCommand) => {
      if (inFlight.current) return;
      inFlight.current = true;
      setBusy(true);
      setUnsent(null);
      setProblem(null);
      const result = await sendCommand(sessionId, pending, guest);
      inFlight.current = false;
      setBusy(false);
      if (result.ok) {
        show(result.data);
        return;
      }
      const current = conflictView(result);
      if (current) {
        show(current);
        return;
      }
      if (result.code === 'network_error') {
        setUnsent(pending);
        return;
      }
      // Anything else (paused elsewhere, ended, not valid any more): show the server's state.
      const fresh = await getSession(sessionId, guest);
      if (fresh.ok && fresh.data.session.id === sessionId) show(fresh.data);
      else if (guest) onLeave();
      else setProblem(fresh.ok ? 'Please try again.' : fresh.message);
    },
    [sessionId, show, guest, onLeave],
  );

  // Back online: re-read the server's state, then resend a lost command once with its original
  // key. The server applies a key at most once, so this can never skip or repeat a step.
  const reconnect = useCallback(() => {
    void (async () => {
      const fresh = await getSession(sessionId, guest);
      if (fresh.ok && fresh.data.session.id === sessionId) show(fresh.data);
      if (unsent && !autoRetried.current.has(unsent.idempotencyKey)) {
        autoRetried.current.add(unsent.idempotencyKey);
        await submit(unsent);
      }
    })();
  }, [sessionId, unsent, submit, show, guest]);
  useOnReconnect(reconnect);

  const command = (next: AdventureCommand) => {
    if (next.command === 'pause' || next.command === 'stop') audio.stop();
    void submit(newPendingCommand(next, view));
  };

  const missionNumber = missions.indexOf(missionKey(step?.interaction) ?? '') + 1;
  const theme = step && !paused && !confirmingStop ? themeFor(step.interaction) : 'story';

  const controls = (
    <nav
      aria-label="Adventure controls"
      className="relative flex w-full max-w-xl justify-between gap-2"
    >
      <div className="flex gap-2">
        <button
          type="button"
          className={controlButton}
          disabled={busy || paused}
          onClick={() => {
            command({ command: 'pause' });
          }}
        >
          <span aria-hidden="true">⏸</span>
          Pause
        </button>
        {audio.available && (
          <button
            type="button"
            className={controlButton}
            aria-pressed={muted}
            onClick={() => {
              setMuted(!muted);
            }}
          >
            <span aria-hidden="true">{muted ? '🔇' : '🔊'}</span>
            {muted ? 'Sound on' : 'Sound off'}
          </button>
        )}
      </div>
      <button
        type="button"
        className={controlButton}
        disabled={busy}
        onClick={() => {
          setConfirmingStop(true);
        }}
      >
        <span aria-hidden="true">✋</span>
        Stop
      </button>
    </nav>
  );

  return (
    <ChildScreen theme={theme} header={ended ? undefined : controls}>
      {!online && !ended && (
        <p
          role="status"
          className="w-full rounded-2xl bg-sky-100 px-4 py-3 text-xl font-semibold text-sky-950"
        >
          Waiting for the internet… Your place is saved.
        </p>
      )}
      {unsent && online && (
        <div role="alert" className="flex w-full flex-col gap-3 rounded-2xl bg-amber-100 p-4">
          <p className="text-xl font-semibold text-amber-950">
            We lost the connection. Nothing was skipped.
          </p>
          <ChildButton disabled={busy} onClick={() => void submit(unsent)}>
            Try again
          </ChildButton>
        </div>
      )}
      {problem && (
        <p role="alert" className="rounded-2xl bg-rose-100 px-4 py-3 text-lg text-rose-950">
          {problem}
        </p>
      )}

      {confirmingStop ? (
        <section aria-labelledby="stop-heading" className="flex w-full flex-col items-center gap-5">
          <CharacterCompanion mood="curious" />
          <h2 id="stop-heading" className="text-3xl font-black">
            Stop this adventure?
          </h2>
          <ChildButton
            onClick={() => {
              setConfirmingStop(false);
            }}
          >
            Keep playing
          </ChildButton>
          <ChildButton
            look="plain"
            disabled={busy}
            onClick={() => {
              setConfirmingStop(false);
              command({ command: 'stop' });
            }}
          >
            Yes, stop
          </ChildButton>
        </section>
      ) : paused && step ? (
        <section
          aria-labelledby="paused-heading"
          className="flex w-full flex-col items-center gap-5"
        >
          <CharacterCompanion mood="idle" />
          <h2
            id="paused-heading"
            ref={headingRef}
            tabIndex={-1}
            className="text-3xl font-black focus:outline-none"
          >
            Paused
          </h2>
          <ChildButton
            disabled={busy}
            onClick={() => {
              command({ command: 'resume' });
            }}
          >
            Carry on
          </ChildButton>
        </section>
      ) : step && view.session.status !== 'abandoned' ? (
        <article
          key={view.session.sessionVersion}
          className="ab-step ab-step-enter flex w-full flex-col items-center gap-5 sm:gap-7"
        >
          <InteractionView
            interaction={step.interaction}
            introducing={view.session.sessionVersion === 1 ? adventure : undefined}
            missionNumber={missionNumber}
            busy={busy || !online}
            audio={audio}
            muted={muted}
            onCommand={command}
            headingRef={headingRef}
            onAgain={onLeave}
          />
          {guest && onParent && 'remindParent' in view && view.remindParent === true && (
            <aside className="ab-trial-note rounded-3xl bg-white/90 p-3 text-base text-slate-900">
              <p className="mb-2">
                <strong>For grown-ups</strong> · Two adventures complete! Sign up to save future
                history and settings, or keep playing as a guest.
              </p>
              <HoldToExit onExit={onParent} label="Hold for parent sign in" />
            </aside>
          )}
        </article>
      ) : (
        <>
          <CharacterCompanion mood="happy" />
          <h2
            ref={headingRef}
            tabIndex={-1}
            className="text-3xl font-black text-balance focus:outline-none"
          >
            {view.session.status === 'expired'
              ? 'This adventure took a long break, so it has finished.'
              : 'Adventure stopped. Well done for trying!'}
          </h2>
          <ChildButton onClick={onLeave}>Back to the start</ChildButton>
        </>
      )}
    </ChildScreen>
  );
}
