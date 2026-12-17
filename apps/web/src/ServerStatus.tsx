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

/** Development indicator of API readiness. */
export function ServerStatus() {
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
    <p
      role="status"
      className={`rounded-full px-4 py-1 text-sm font-semibold ${statusStyle[status]}`}
    >
      {statusText[status]}
    </p>
  );
}
