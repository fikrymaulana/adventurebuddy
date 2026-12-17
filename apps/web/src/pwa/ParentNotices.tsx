import { useState } from 'react';
import { useOnline } from './online.ts';
import { dismissIosHint, installOffer, promptInstall, shouldShowIosHint } from './install.ts';
import { applyUpdate, updateReady } from './service-worker.ts';
import { useStore } from './store.ts';

const notice =
  'flex w-full max-w-xl flex-wrap items-center justify-between gap-3 rounded-xl px-4 py-3';
const noticeButton =
  'min-h-11 rounded-lg bg-sky-800 px-4 font-semibold text-white hover:bg-sky-900 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-sky-800';

/**
 * Parent-area notices (ADR 0008): offline state, a waiting update and installing. Never rendered
 * in child mode, so updates and install prompts cannot interrupt an adventure.
 */
export function ParentNotices() {
  const online = useOnline();
  const update = useStore(updateReady);
  const offer = useStore(installOffer);
  const [iosHint, setIosHint] = useState(shouldShowIosHint);

  return (
    <div className="flex w-full flex-col items-center gap-2" aria-live="polite">
      {!online && (
        <p role="status" className={`${notice} bg-amber-200 text-amber-950`}>
          You’re offline. Changes can’t be saved until you’re back online.
        </p>
      )}
      {update && (
        <div className={`${notice} bg-sky-100 text-sky-950`}>
          <p>A new version of Adventure Buddy is ready.</p>
          <button type="button" className={noticeButton} onClick={applyUpdate}>
            Update now
          </button>
        </div>
      )}
      {offer && (
        <div className={`${notice} bg-sky-100 text-sky-950`}>
          <p>Add Adventure Buddy to this device for full-screen play.</p>
          <button type="button" className={noticeButton} onClick={() => void promptInstall()}>
            Install app
          </button>
        </div>
      )}
      {iosHint && (
        <div className={`${notice} bg-sky-100 text-sky-950`}>
          <p>
            To install, tap <strong>Share</strong>, then <strong>Add to Home Screen</strong>.
          </p>
          <button
            type="button"
            className={noticeButton}
            onClick={() => {
              dismissIosHint();
              setIosHint(false);
            }}
          >
            Got it
          </button>
        </div>
      )}
    </div>
  );
}
