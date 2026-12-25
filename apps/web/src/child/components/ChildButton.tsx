import type { ComponentPropsWithRef } from 'react';
import { bigButton } from '../styles.ts';

const LOOKS = {
  /** The one thing to do on this screen. */
  primary: 'ab-chunky bg-[#d93e16] text-white [--ab-edge:#a92d16] hover:bg-[#c53610]',
  /** "I did it": teal, as in the original. */
  done: 'ab-chunky bg-teal-400 text-teal-950 [--ab-edge:#0d9488] hover:bg-teal-300',
  /** An answer or a lesser choice. */
  plain: 'ab-chunky bg-white text-slate-900 [--ab-edge:#94a3b8] hover:bg-slate-50',
} as const;

export function ChildButton({
  look = 'primary',
  busy = false,
  pinned = false,
  className = '',
  children,
  ...props
}: ComponentPropsWithRef<'button'> & {
  look?: keyof typeof LOOKS;
  busy?: boolean;
  /** Stays in view at the bottom on screens too short for the whole step. */
  pinned?: boolean;
}) {
  return (
    <button
      type="button"
      aria-busy={busy || undefined}
      className={`${bigButton} ${LOOKS[look]} ${pinned ? 'sticky bottom-4 z-20' : ''} ${className}`}
      {...props}
    >
      {children}
    </button>
  );
}
