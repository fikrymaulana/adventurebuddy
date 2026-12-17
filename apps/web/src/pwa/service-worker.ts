import { createStore } from './store.ts';

/** True when a new version is installed and waiting (ADR 0008 §2). */
export const updateReady = createStore(false);

let waiting: ServiceWorker | null = null;

/**
 * Registers /sw.js in production builds only. A new version waits; the parent area offers to
 * apply it, so an adventure is never interrupted.
 */
export function registerServiceWorker(): void {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js', { scope: '/' })
      .then((registration) => {
        const track = (worker: ServiceWorker | null) => {
          if (!worker) return;
          const check = () => {
            // A waiting worker with an existing controller is an update, not the first install.
            if (worker.state === 'installed' && navigator.serviceWorker.controller) {
              waiting = worker;
              updateReady.set(true);
            }
          };
          check();
          worker.addEventListener('statechange', check);
        };
        track(registration.waiting);
        registration.addEventListener('updatefound', () => {
          track(registration.installing);
        });
      })
      .catch(() => undefined);
  });
}

/** Activates the waiting version and reloads. Call only from the parent area. */
export function applyUpdate(): void {
  if (!waiting) return;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    window.location.reload();
  });
  waiting.postMessage('activate-update');
}
