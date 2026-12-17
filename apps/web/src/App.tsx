import type { CurrentUserResponse } from '@adventure-buddy/contracts';
import { useCallback, useEffect, useState } from 'react';
import { getCurrentUser } from './api/parent.ts';
import { ChildMode } from './child/ChildMode.tsx';
import { AuthScreen } from './parent/AuthScreen.tsx';
import { Dashboard } from './parent/Dashboard.tsx';
import { ServerStatus } from './ServerStatus.tsx';

type Session =
  | { state: 'checking' }
  | { state: 'signedOut' }
  | { state: 'signedIn'; user: CurrentUserResponse }
  | { state: 'childMode'; user: CurrentUserResponse };

export function App() {
  const [session, setSession] = useState<Session>({ state: 'checking' });

  useEffect(() => {
    const controller = new AbortController();
    void getCurrentUser(controller.signal).then((result) => {
      if (controller.signal.aborted) return;
      setSession(result.ok ? { state: 'signedIn', user: result.data } : { state: 'signedOut' });
    });
    return () => {
      controller.abort();
    };
  }, []);

  const signOut = useCallback(() => {
    setSession({ state: 'signedOut' });
  }, []);

  if (session.state === 'childMode') {
    const { user } = session;
    return (
      <ChildMode
        onExit={() => {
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
      <main className="flex w-full flex-1 flex-col items-center">
        {session.state === 'checking' && <p>Loading…</p>}
        {session.state === 'signedOut' && (
          <AuthScreen
            onSignedIn={(user) => {
              setSession({ state: 'signedIn', user });
            }}
          />
        )}
        {session.state === 'signedIn' && (
          <Dashboard
            user={session.user}
            onSignedOut={signOut}
            onPlay={() => {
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
