import type {
  AdventureSummary,
  ChildProfileResponse,
  SessionView,
} from '@adventure-buddy/contracts';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  abandonSession,
  conflictView,
  getSession,
  listAdventures,
  newPendingCommand,
  sendCommand,
  startSession,
} from '../api/adventures.ts';
import type { ApiFailure } from '../api/client.ts';
import { listChildren } from '../api/parent.ts';
import { useOnReconnect } from '../pwa/online.ts';
import { CharacterCompanion } from './components/CharacterCompanion.tsx';
import { ChildButton } from './components/ChildButton.tsx';
import { ChildScreen } from './components/ChildScreen.tsx';
import { forgetSession, readMemory, rememberChild, rememberSession } from './device.ts';
import { HoldToExit } from './HoldToExit.tsx';
import { Player } from './Player.tsx';
import { ChildHome } from './screens/ChildHome.tsx';
import { chooseAdventure, resolveChild } from './selection.ts';

/** An unfinished adventure from before a refresh or a closed app. */
interface OpenSession {
  view: SessionView;
  missions: string[];
}

type Screen =
  | { name: 'loading' }
  | { name: 'load_failed'; message: string }
  | { name: 'needs_grown_up'; message: string }
  | { name: 'home'; child: ChildProfileResponse; open: OpenSession | undefined }
  | {
      name: 'playing';
      child: ChildProfileResponse;
      view: SessionView;
      missions: string[];
      adventure: AdventureSummary | undefined;
    };

const SIGN_IN_AGAIN = 'Ask a grown-up to sign in again.';
const NOTHING_SUITABLE = 'No adventures just now. Ask a grown-up.';

/** Words for a child; the server's messages are written for parents. */
function childMessage(failure: ApiFailure): string {
  if (failure.code === 'network_error') return 'No internet. Ask a grown-up to check the Wi-Fi.';
  if (failure.status === 401) return SIGN_IN_AGAIN;
  return 'Oops! That didn’t work. Let’s try again.';
}

/** The adventure this device was playing, if the server still has it open for this child. */
async function findOpenSession(child: ChildProfileResponse): Promise<OpenSession | undefined> {
  const memory = readMemory();
  if (!memory?.session || memory.childId !== child.id) return undefined;
  const result = await getSession(memory.session.id);
  if (!result.ok) {
    if (result.status === 404) forgetSession();
    return undefined;
  }
  const { session } = result.data;
  if (session.childProfileId !== child.id) return undefined;
  if (session.status !== 'active' && session.status !== 'paused') {
    forgetSession();
    return undefined;
  }
  return { view: result.data, missions: memory.session.missions };
}

/**
 * Child mode: one home screen, then the player. Who is playing and which adventure are settled
 * without asking the child. No account controls, settings or links; only a grown-up's
 * press-and-hold returns to the parent area.
 */
export function ChildMode({ onExit }: { onExit: () => void }) {
  const [screen, setScreen] = useState<Screen>({ name: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  /** Set from the first tap until it is dealt with, so a double tap starts one adventure. */
  const starting = useRef(false);

  useEffect(() => {
    let active = true;
    const cancelled = () => !active;
    void (async () => {
      const children = await listChildren();
      if (cancelled()) return;
      if (!children.ok) {
        setScreen(
          children.status === 401
            ? { name: 'needs_grown_up', message: SIGN_IN_AGAIN }
            : { name: 'load_failed', message: childMessage(children) },
        );
        return;
      }
      const resolved = resolveChild(children.data.items, readMemory()?.childId);
      if (resolved.status === 'needs_grown_up') {
        setScreen({
          name: 'needs_grown_up',
          message:
            resolved.reason === 'none'
              ? 'Ask a grown-up to add a player.'
              : 'Ask a grown-up to choose who is playing.',
        });
        return;
      }
      const { child } = resolved;
      rememberChild(child.id);
      const open = await findOpenSession(child);
      if (!cancelled()) setScreen({ name: 'home', child, open });
    })();
    return () => {
      active = false;
    };
  }, [attempt]);

  const retry = useCallback(() => {
    setScreen({ name: 'loading' });
    setAttempt((n) => n + 1);
  }, []);
  const onReconnect = useCallback(() => {
    if (screen.name === 'load_failed') retry();
    else setProblem(null);
  }, [screen.name, retry]);
  useOnReconnect(onReconnect);

  /** Runs one home-screen action at a time; a returned message is shown to the child. */
  async function act(action: () => Promise<string | null>) {
    if (starting.current) return;
    starting.current = true;
    setBusy(true);
    setProblem(null);
    setProblem(await action());
    setBusy(false);
    starting.current = false;
  }

  const startNew = (child: ChildProfileResponse, open: OpenSession | undefined) =>
    act(async () => {
      const adventures = await listAdventures();
      if (!adventures.ok) return childMessage(adventures);
      const previous = readMemory()?.previousAdventureId;
      const adventure = chooseAdventure(adventures.data.items, child, previous);
      if (!adventure) return NOTHING_SUITABLE;
      if (open) {
        // "Something new": end the unfinished one, or the same adventure would resume.
        const ended = await abandonSession(open.view.session.id);
        if (!ended.ok && ended.code === 'network_error') return childMessage(ended);
        forgetSession();
      }
      const started = await startSession(child.id, adventure.id);
      if (!started.ok) {
        setScreen({ name: 'home', child, open: undefined });
        return childMessage(started);
      }
      const view = started.data;
      rememberSession(child.id, { id: view.session.id, adventureId: adventure.id });
      setScreen({ name: 'playing', child, view, missions: [], adventure });
      return null;
    });

  const resume = (child: ChildProfileResponse, open: OpenSession) =>
    act(async () => {
      let { view } = open;
      if (view.session.status === 'paused') {
        const result = await sendCommand(
          view.session.id,
          newPendingCommand({ command: 'resume' }, view),
        );
        if (result.ok) view = result.data;
        else {
          const current = conflictView(result);
          if (!current && result.code !== 'session_ended') return childMessage(result);
          if (!current) {
            forgetSession();
            setScreen({ name: 'home', child, open: undefined });
            return null;
          }
          view = current;
        }
      }
      setScreen({ name: 'playing', child, view, missions: open.missions, adventure: undefined });
      return null;
    });

  const child = 'child' in screen ? screen.child : undefined;
  const voiceEnabled = child?.preferences.voiceEnabled !== false;

  return (
    <div data-reduced-motion={child?.preferences.reducedMotion === true ? 'true' : undefined}>
      {screen.name === 'loading' && (
        <ChildScreen theme="home">
          <CharacterCompanion mood="idle" size="lg" />
          <p role="status" className="text-2xl font-bold">
            Here we come!
          </p>
        </ChildScreen>
      )}
      {(screen.name === 'load_failed' || screen.name === 'needs_grown_up') && (
        <ChildScreen
          theme="home"
          footer={
            <HoldToExit
              onExit={onExit}
              {...(screen.name === 'needs_grown_up'
                ? { label: 'Grown-ups: press and hold to set up' }
                : {})}
            />
          }
        >
          <CharacterCompanion mood="curious" size="lg" />
          <h1 role="alert" className="text-3xl font-black text-balance">
            {screen.message}
          </h1>
          {screen.name === 'load_failed' && <ChildButton onClick={retry}>Try again</ChildButton>}
        </ChildScreen>
      )}
      {screen.name === 'home' && (
        <ChildHome
          canResume={screen.open !== undefined}
          busy={busy}
          problem={problem}
          voiceEnabled={voiceEnabled}
          onBored={() => {
            void startNew(screen.child, screen.open);
          }}
          onResume={() => {
            if (screen.open) void resume(screen.child, screen.open);
          }}
          onExit={onExit}
        />
      )}
      {screen.name === 'playing' && (
        <Player
          initial={screen.view}
          voiceEnabled={voiceEnabled}
          adventure={screen.adventure}
          earlierMissions={screen.missions}
          onLeave={() => {
            setScreen({ name: 'home', child: screen.child, open: undefined });
          }}
        />
      )}
    </div>
  );
}
