import type { CurrentUserResponse } from '@adventure-buddy/contracts';
import { useCallback, useEffect, useState } from 'react';
import { getCurrentUser } from './api/parent.ts';
import { inParentArea, setParentArea } from './child/area.ts';
import { ChildMode } from './child/ChildMode.tsx';
import { rememberChild } from './child/device.ts';
import { AuthScreen } from './parent/AuthScreen.tsx';
import { Dashboard } from './parent/Dashboard.tsx';
import { useOnReconnect } from './pwa/online.ts';
import { ParentNotices } from './pwa/ParentNotices.tsx';
import { ServerStatus } from './ServerStatus.tsx';

type Session =
  | { state: 'checking' }
  /** Started without a connection: the cached shell shows this instead of a broken page. */
  | { state: 'offline' }
  | { state: 'signedOut' }
  | { state: 'signedIn'; user: CurrentUserResponse }
  | { state: 'childMode'; user: CurrentUserResponse };

export function App() {
  const [session, setSession] = useState<Session>({ state: 'checking' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    void getCurrentUser(controller.signal).then((result) => {
      if (controller.signal.aborted) return;
      setSession(
        result.ok
          ? // Launching opens the child home directly; reloading the parent area stays there.
            { state: inParentArea() ? 'signedIn' : 'childMode', user: result.data }
          : result.code === 'network_error'
            ? { state: 'offline' }
            : { state: 'signedOut' },
      );
    });
    return () => {
      controller.abort();
    };
  }, [attempt]);

  const retryIfOffline = useCallback(() => {
    if (session.state === 'offline') setAttempt((n) => n + 1);
  }, [session.state]);
  useOnReconnect(retryIfOffline);

  const signOut = useCallback(() => {
    setParentArea(false);
    setSession({ state: 'signedOut' });
  }, []);

  if (session.state === 'childMode') {
    const { user } = session;
    return (
      <ChildMode
        onExit={() => {
          setParentArea(true);
          setSession({ state: 'signedIn', user });
        }}
      />
    );
  }

  return (
    <div className="flex min-h-dvh flex-col items-center gap-8 bg-amber-50 p-6 text-center text-slate-900">
      <header>
        <h1 className="text-4xl font-bold tracking-tight">Adventure Buddy</h1>
      </header>
      <ParentNotices />
      <main className="flex w-full flex-1 flex-col items-center">
        {session.state === 'checking' && <p>Loading…</p>}
        {session.state === 'offline' && (
          <section aria-labelledby="offline-heading" className="flex max-w-md flex-col gap-3">
            <h2 id="offline-heading" className="text-2xl font-bold">
              No internet connection
            </h2>
            <p className="text-lg">
              Adventure Buddy needs the internet to start. Ask a grown-up to check the Wi-Fi.
            </p>
            <p className="text-slate-700">We’ll carry on as soon as you’re back online.</p>
          </section>
        )}
        {session.state === 'signedOut' && (
          <AuthScreen
            onSignedIn={(user) => {
              setParentArea(true);
              setSession({ state: 'signedIn', user });
            }}
          />
        )}
        {session.state === 'signedIn' && (
          <Dashboard
            user={session.user}
            onSignedOut={signOut}
            onPlay={(childId) => {
              rememberChild(childId);
              setParentArea(false);
              setSession({ state: 'childMode', user: session.user });
            }}
          />
        )}
      </main>
      <footer>
        <ServerStatus />
      </footer>
    </div>
  );
}
