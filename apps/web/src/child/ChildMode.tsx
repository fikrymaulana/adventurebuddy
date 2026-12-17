import type {
  AdventureSummary,
  ChildProfileResponse,
  SessionView,
} from '@adventure-buddy/contracts';
import { useEffect, useState } from 'react';
import { listAdventures, startSession } from '../api/adventures.ts';
import { listChildren } from '../api/parent.ts';
import { HoldToExit } from './HoldToExit.tsx';
import { Player } from './Player.tsx';
import { primaryBig, secondaryBig } from './styles.ts';

type Screen =
  | { name: 'who' }
  | { name: 'adventures'; child: ChildProfileResponse }
  | { name: 'playing'; child: ChildProfileResponse; view: SessionView };

/**
 * Child mode: who is playing, which adventure, then the player. No account controls, settings
 * or links leave this screen; only a grown-up's press-and-hold returns to the parent area.
 */
export function ChildMode({ onExit }: { onExit: () => void }) {
  const [screen, setScreen] = useState<Screen>({ name: 'who' });
  const reducedMotion = screen.name !== 'who' && screen.child.preferences.reducedMotion === true;

  return (
    <div
      data-reduced-motion={reducedMotion ? 'true' : undefined}
      className="flex min-h-dvh w-full flex-col items-center gap-6 bg-sky-50 p-4 text-center text-slate-900 sm:p-8"
    >
      {screen.name === 'playing' ? (
        <Player
          initial={screen.view}
          voiceEnabled={screen.child.preferences.voiceEnabled !== false}
          onLeave={() => {
            setScreen({ name: 'adventures', child: screen.child });
          }}
        />
      ) : (
        <>
          <main className="flex w-full flex-1 flex-col items-center gap-6">
            {screen.name === 'who' ? (
              <WhoIsPlaying
                onPick={(child) => {
                  setScreen({ name: 'adventures', child });
                }}
              />
            ) : (
              <AdventureList
                child={screen.child}
                onBack={() => {
                  setScreen({ name: 'who' });
                }}
                onStarted={(view) => {
                  setScreen({ name: 'playing', child: screen.child, view });
                }}
              />
            )}
          </main>
          <footer>
            <HoldToExit onExit={onExit} />
          </footer>
        </>
      )}
    </div>
  );
}

function useLoad<T>(load: () => Promise<{ ok: true; data: T } | { ok: false; message: string }>) {
  const [state, setState] = useState<
    { state: 'loading' } | { state: 'error'; message: string } | { state: 'ready'; data: T }
  >({ state: 'loading' });
  useEffect(() => {
    let active = true;
    void load().then((result) => {
      if (!active) return;
      setState(
        result.ok
          ? { state: 'ready', data: result.data }
          : { state: 'error', message: result.message },
      );
    });
    return () => {
      active = false;
    };
    // Loaded once per screen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return state;
}

function WhoIsPlaying({ onPick }: { onPick: (child: ChildProfileResponse) => void }) {
  const children = useLoad(listChildren);
  return (
    <section aria-labelledby="who-heading" className="flex w-full max-w-md flex-col gap-4">
      <h1 id="who-heading" className="text-4xl font-bold">
        Who is playing?
      </h1>
      {children.state === 'loading' && <p className="text-xl">Loading…</p>}
      {children.state === 'error' && (
        <p role="alert" className="text-xl text-rose-900">
          {children.message}
        </p>
      )}
      {children.state === 'ready' &&
        (children.data.items.length === 0 ? (
          <p className="text-xl">Ask a grown-up to add a profile first.</p>
        ) : (
          children.data.items.map((child) => (
            <button
              key={child.id}
              type="button"
              className={primaryBig}
              onClick={() => {
                onPick(child);
              }}
            >
              {child.nickname}
            </button>
          ))
        ))}
    </section>
  );
}

function AdventureList({
  child,
  onBack,
  onStarted,
}: {
  child: ChildProfileResponse;
  onBack: () => void;
  onStarted: (view: SessionView) => void;
}) {
  const adventures = useLoad(listAdventures);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function start(adventure: AdventureSummary) {
    setStarting(true);
    setError(null);
    const result = await startSession(child.id, adventure.id);
    setStarting(false);
    if (result.ok) onStarted(result.data);
    else setError(result.message);
  }

  const suitable =
    adventures.state === 'ready'
      ? adventures.data.items.filter((adventure) => adventure.ageBands.includes(child.ageBand))
      : [];

  return (
    <section aria-labelledby="adventures-heading" className="flex w-full max-w-2xl flex-col gap-4">
      <h1 id="adventures-heading" className="text-4xl font-bold">
        Hi {child.nickname}! Pick an adventure
      </h1>
      {adventures.state === 'loading' && <p className="text-xl">Loading…</p>}
      {adventures.state === 'error' && (
        <p role="alert" className="text-xl text-rose-900">
          {adventures.message}
        </p>
      )}
      {adventures.state === 'ready' && suitable.length === 0 && (
        <p className="text-xl">No adventures yet. Ask a grown-up.</p>
      )}
      <ul className="grid gap-4 sm:grid-cols-2" aria-label="Adventures">
        {suitable.map((adventure) => (
          <li key={adventure.id}>
            <button
              type="button"
              disabled={starting}
              className="flex min-h-40 w-full flex-col items-start gap-2 rounded-3xl bg-white p-6 text-left shadow-md hover:bg-amber-50 focus:outline-none focus-visible:ring-4 focus-visible:ring-sky-900 disabled:opacity-60"
              onClick={() => void start(adventure)}
            >
              <span className="text-2xl font-bold">{adventure.title}</span>
              <span className="text-lg text-slate-700">{adventure.summary}</span>
              <span className="text-base font-semibold text-sky-900">
                About {String(adventure.estimatedMinutes)} minutes
              </span>
            </button>
          </li>
        ))}
      </ul>
      {error && (
        <p role="alert" className="text-xl text-rose-900">
          {error}
        </p>
      )}
      <button type="button" className={`${secondaryBig} self-center sm:w-auto`} onClick={onBack}>
        Someone else is playing
      </button>
    </section>
  );
}
