import type { AgeBand, GuestView } from '@adventure-buddy/contracts';
import { useEffect, useState } from 'react';
import { getGuest, startGuest } from '../api/adventures.ts';
import { Player } from './Player.tsx';
import { ChildHome } from './screens/ChildHome.tsx';

/** Only an explicit tap can reopen a real-world activity. No profile or local history. */
export function GuestMode({ ageBand, onParent }: { ageBand: AgeBand; onParent: () => void }) {
  const [view, setView] = useState<GuestView | null>(null);
  const [playing, setPlaying] = useState(false);
  const [busy, setBusy] = useState(true);
  const [problem, setProblem] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    void getGuest().then((result) => {
      if (!active) return;
      const current = result.ok ? result.data : null;
      setView(current && ['active', 'paused'].includes(current.session.status) ? current : null);
      setBusy(false);
    });
    return () => {
      active = false;
    };
  }, [attempt]);
  function home() {
    setPlaying(false);
    setView(null);
    setBusy(true);
    setAttempt((n) => n + 1);
  }
  async function start() {
    setBusy(true);
    setProblem(null);
    const result = await startGuest(ageBand, view?.session.id);
    if (result.ok) {
      setView(result.data);
      setPlaying(true);
    } else if (result.status === 409) {
      home();
      return;
    } else setProblem('We couldn’t start. Please try again.');
    setBusy(false);
  }
  if (playing && view)
    return (
      <Player
        guest
        initial={view}
        adventure={view.adventure}
        voiceEnabled
        onLeave={home}
        onParent={onParent}
      />
    );
  return (
    <ChildHome
      canResume={view?.adventure.ageBands.includes(ageBand) === true}
      busy={busy}
      problem={problem}
      voiceEnabled
      onBored={() => void start()}
      onResume={() => {
        setPlaying(true);
      }}
      onExit={onParent}
      exitLabel={
        ageBand === '6-8' ? 'Ages 6–8 · Hold for grown-ups' : 'Grown-ups: hold for age & sign in'
      }
    />
  );
}
