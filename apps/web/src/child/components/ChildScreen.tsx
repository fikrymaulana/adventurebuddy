import type { ReactNode } from 'react';

/** One colour mood per kind of screen, so a child sees the change without reading. */
const THEMES = {
  home: 'from-sky-300 to-purple-300',
  story: 'from-teal-200 to-sky-300',
  mission: 'from-orange-200 to-pink-200',
  choice: 'from-violet-200 to-sky-200',
  finish: 'from-yellow-200 to-orange-300',
} as const;
export type ScreenTheme = keyof typeof THEMES;

/** The full-screen frame: background, notch-safe padding and a centred column. */
export function ChildScreen({
  theme,
  header,
  footer,
  step = false,
  children,
}: {
  theme: ScreenTheme;
  header?: ReactNode;
  footer?: ReactNode;
  /** The children are one step: see `.ab-step` in index.css. */
  step?: boolean;
  children: ReactNode;
}) {
  return (
    <div
      data-theme={theme}
      className={`ab-child-screen relative flex min-h-dvh w-full flex-col items-center gap-4 overflow-clip bg-gradient-to-b text-center text-slate-900 ${THEMES[theme]}`}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute top-10 -left-10 h-40 w-40 rounded-full bg-white/25 blur-2xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-10 bottom-20 h-56 w-56 rounded-full bg-purple-400/20 blur-2xl"
      />
      {theme === 'home' && (
        <div aria-hidden="true" className="ab-meadow">
          <i />
          <i />
          <i />
        </div>
      )}
      {header}
      <main
        className={`relative flex w-full max-w-md flex-1 flex-col items-center justify-center gap-5 sm:max-w-xl sm:gap-7 ${step ? 'ab-step' : ''}`}
      >
        {children}
      </main>
      {footer && <footer className="relative">{footer}</footer>}
    </div>
  );
}
