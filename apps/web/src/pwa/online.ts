import { useEffect, useSyncExternalStore } from 'react';

function subscribe(listener: () => void) {
  window.addEventListener('online', listener);
  window.addEventListener('offline', listener);
  return () => {
    window.removeEventListener('online', listener);
    window.removeEventListener('offline', listener);
  };
}

/** Whether the browser believes it is online (ADR 0008 §3). Failed requests are handled too. */
export function useOnline(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => navigator.onLine,
    () => true,
  );
}

/** Calls `callback` each time the connection comes back. */
export function useOnReconnect(callback: () => void): void {
  useEffect(() => {
    window.addEventListener('online', callback);
    return () => {
      window.removeEventListener('online', callback);
    };
  }, [callback]);
}
