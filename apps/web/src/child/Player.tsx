import type { AdventureCommand, SessionView } from '@adventure-buddy/contracts';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  conflictView,
  getSession,
  newPendingCommand,
  sendCommand,
  type PendingCommand,
} from '../api/adventures.ts';
import { useOnline, useOnReconnect } from '../pwa/online.ts';
import { InteractionView } from './InteractionView.tsx';
import { controlButton, primaryBig, secondaryBig } from './styles.ts';
import { useStepAudio } from './useStepAudio.ts';

interface Props {
  initial: SessionView;
  voiceEnabled: boolean;
  /** Back to the adventure list (never to parent controls). */
  onLeave: () => void;
}

/**
 * The full-screen player. It only ever shows the step the server returned: commands are intent,
 * and the server's answer (or its current view, after a conflict) replaces local state.
 */
export function Player({ initial, voiceEnabled, onLeave }: Props) {
  const [view, setView] = useState(initial);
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

  const step = view.step;
  const audio = useStepAudio(step?.interaction.audio?.url, { autoplay: voiceEnabled, muted });

  useEffect(() => {
    headingRef.current?.focus();
  }, [view.session.sessionVersion]);

  const submit = useCallback(
    async (pending: PendingCommand) => {
      setBusy(true);
      setUnsent(null);
      setProblem(null);
      const result = await sendCommand(sessionId, pending);
      setBusy(false);
      if (result.ok) {
        setView(result.data);
        return;
      }
      const current = conflictView(result);
      if (current) {
        setView(current);
        return;
      }
      if (result.code === 'network_error') {
        setUnsent(pending);
        return;
      }
      // Anything else (paused elsewhere, ended, not valid any more): show the server's state.
      const fresh = await getSession(sessionId);
      if (fresh.ok) setView(fresh.data);
      else setProblem(fresh.message);
    },
    [sessionId],
  );

  // Back online: re-read the server's state, then resend a lost command once with its original
  // key. The server applies a key at most once, so this can never skip or repeat a step.
  const reconnect = useCallback(() => {
    void (async () => {
      const fresh = await getSession(sessionId);
      if (fresh.ok) setView(fresh.data);
      if (unsent && !autoRetried.current.has(unsent.idempotencyKey)) {
        autoRetried.current.add(unsent.idempotencyKey);
        await submit(unsent);
      }
    })();
  }, [sessionId, unsent, submit]);
  useOnReconnect(reconnect);

  const command = (next: AdventureCommand) => {
    if (next.command === 'pause' || next.command === 'stop') audio.stop();
    void submit(newPendingCommand(next, view));
  };

  const ended =
    step === null || (view.session.status !== 'active' && view.session.status !== 'paused');
  const paused = view.session.status === 'paused';

  return (
    <div className="flex w-full flex-1 flex-col items-center gap-6">
      {!ended && (
        <nav
          aria-label="Adventure controls"
          className="flex w-full max-w-2xl justify-between gap-3"
        >
          <div className="flex gap-3">
            <button
              type="button"
              className={controlButton}
              disabled={busy || paused}
              onClick={() => {
                command({ command: 'pause' });
              }}
            >
              Pause
            </button>
            {audio.available && (
              <>
                <button type="button" className={controlButton} onClick={audio.replay}>
                  Repeat
                </button>
                <button
                  type="button"
                  className={controlButton}
                  aria-pressed={muted}
                  onClick={() => {
                    setMuted(!muted);
                  }}
                >
                  {muted ? 'Sound on' : 'Sound off'}
                </button>
              </>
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
            Stop
          </button>
        </nav>
      )}

      {!online && !ended && (
        <p
          role="status"
          className="w-full max-w-md rounded-2xl bg-sky-100 px-4 py-3 text-xl font-semibold text-sky-950"
        >
          Waiting for the internet… Your place is saved.
        </p>
      )}
      {unsent && online && (
        <div
          role="alert"
          className="flex w-full max-w-md flex-col gap-3 rounded-2xl bg-amber-100 p-4"
        >
          <p className="text-xl font-semibold text-amber-950">
            We lost the connection. Nothing was skipped.
          </p>
          <button
            type="button"
            className={primaryBig}
            disabled={busy}
            onClick={() => void submit(unsent)}
          >
            Try again
          </button>
        </div>
      )}
      {problem && (
        <p role="alert" className="rounded-2xl bg-rose-100 px-4 py-3 text-lg text-rose-950">
          {problem}
        </p>
      )}

      {confirmingStop ? (
        <section aria-labelledby="stop-heading" className="flex w-full max-w-md flex-col gap-4">
          <h2 id="stop-heading" className="text-3xl font-bold">
            Stop this adventure?
          </h2>
          <button
            type="button"
            className={primaryBig}
            disabled={busy}
            onClick={() => {
              setConfirmingStop(false);
              command({ command: 'stop' });
            }}
          >
            Yes, stop
          </button>
          <button
            type="button"
            className={secondaryBig}
            onClick={() => {
              setConfirmingStop(false);
            }}
          >
            Keep playing
          </button>
        </section>
      ) : paused && step ? (
        <section aria-labelledby="paused-heading" className="flex w-full max-w-md flex-col gap-4">
          <h2 id="paused-heading" ref={headingRef} tabIndex={-1} className="text-3xl font-bold">
            Paused
          </h2>
          <button
            type="button"
            className={primaryBig}
            disabled={busy}
            onClick={() => {
              command({ command: 'resume' });
            }}
          >
            Carry on
          </button>
        </section>
      ) : step && view.session.status !== 'abandoned' ? (
        <InteractionView
          interaction={step.interaction}
          busy={busy || !online}
          onCommand={command}
          headingRef={headingRef}
        />
      ) : (
        <h2 ref={headingRef} tabIndex={-1} className="text-3xl font-bold">
          {view.session.status === 'expired'
            ? 'This adventure took a long break, so it has finished.'
            : 'Adventure stopped. Well done for trying!'}
        </h2>
      )}

      {ended && (
        <button type="button" className={`${primaryBig} max-w-md`} onClick={onLeave}>
          Back to adventures
        </button>
      )}
    </div>
  );
}
