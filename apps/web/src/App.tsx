import { useEffect, useState } from 'react';
import { fetchReadiness } from './api/health.ts';

type ApiStatus = 'checking' | 'ready' | 'unavailable';

const statusText: Record<ApiStatus, string> = {
  checking: 'Checking the server…',
  ready: 'Server ready',
  unavailable: 'Server unavailable',
};

const statusStyle: Record<ApiStatus, string> = {
  checking: 'bg-slate-100 text-slate-800',
  ready: 'bg-emerald-100 text-emerald-900',
  unavailable: 'bg-rose-100 text-rose-900',
};

export function App() {
  const [status, setStatus] = useState<ApiStatus>('checking');

  useEffect(() => {
    const controller = new AbortController();
    void fetchReadiness(controller.signal).then((readiness) => {
      if (controller.signal.aborted) return;
      setStatus(readiness?.status === 'ready' ? 'ready' : 'unavailable');
    });
    return () => {
      controller.abort();
    };
  }, []);

  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-6 bg-amber-50 p-6 text-center text-slate-900">
      <h1 className="text-4xl font-bold tracking-tight">Adventure Buddy</h1>
      <p className="max-w-md text-lg text-slate-700">
        Development build. The adventure experience arrives in later phases.
      </p>
      <p
        role="status"
        className={`rounded-full px-5 py-2 text-base font-semibold ${statusStyle[status]}`}
      >
        {statusText[status]}
      </p>
    </main>
  );
}
