/** Large, high-contrast touch targets for children (at least 64px tall). */
export const bigButton =
  'min-h-16 w-full rounded-2xl px-6 py-4 text-2xl font-bold shadow-sm focus:outline-none focus-visible:ring-4 focus-visible:ring-offset-2 disabled:opacity-60';

export const primaryBig = `${bigButton} bg-sky-700 text-white hover:bg-sky-800 focus-visible:ring-sky-900`;
export const secondaryBig = `${bigButton} border-2 border-slate-500 bg-white text-slate-900 hover:bg-slate-100 focus-visible:ring-sky-900`;

/** The control bar buttons: pause, repeat, stop. */
export const controlButton =
  'min-h-14 min-w-14 rounded-xl border-2 border-slate-500 bg-white px-4 text-lg font-bold text-slate-900 hover:bg-slate-100 focus:outline-none focus-visible:ring-4 focus-visible:ring-sky-900 disabled:opacity-60';
