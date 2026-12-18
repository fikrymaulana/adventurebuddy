import { useEffect, useRef, useState } from 'react';

/** How long a grown-up holds the button. Long enough that a child tapping around won't. */
export const HOLD_MS = 2000;

/**
 * Leaves child mode only after a sustained press (pointer, or Space/Enter held down), so a child
 * cannot reach parent controls by tapping. No browser dialogs.
 */
export function HoldToExit({
  onExit,
  label = 'Grown-ups: press and hold to exit',
}: {
  onExit: () => void;
  label?: string;
}) {
  const [holding, setHolding] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const start = () => {
    if (timer.current !== undefined) return;
    setHolding(true);
    timer.current = setTimeout(() => {
      timer.current = undefined;
      setHolding(false);
      onExit();
    }, HOLD_MS);
  };
  const cancel = () => {
    clearTimeout(timer.current);
    timer.current = undefined;
    setHolding(false);
  };
  useEffect(() => cancel, []);

  return (
    <button
      type="button"
      className="relative min-h-12 overflow-hidden rounded-xl border-2 border-slate-500 bg-white px-4 text-base font-semibold text-slate-800 focus:outline-none focus-visible:ring-4 focus-visible:ring-sky-900"
      onPointerDown={start}
      onPointerUp={cancel}
      onPointerLeave={cancel}
      onPointerCancel={cancel}
      onKeyDown={(event) => {
        if ((event.key === ' ' || event.key === 'Enter') && !event.repeat) {
          event.preventDefault();
          start();
        }
      }}
      onKeyUp={cancel}
      onBlur={cancel}
      onContextMenu={(event) => {
        event.preventDefault();
      }}
    >
      <span
        aria-hidden="true"
        className={`ab-hold-fill absolute inset-y-0 left-0 bg-amber-200 ${holding ? 'ab-holding' : ''}`}
      />
      <span className="relative">{label}</span>
    </button>
  );
}
