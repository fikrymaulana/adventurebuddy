import type { StepAudio } from '../useStepAudio.ts';

/** Replays the step. Glows when the browser blocked sound until a tap. */
export function HearAgain({ audio, muted = false }: { audio: StepAudio; muted?: boolean }) {
  if (!audio.available) return null;
  return (
    <button
      type="button"
      disabled={muted}
      onClick={audio.replay}
      className={`ab-hear relative inline-flex min-h-14 items-center gap-2 rounded-full border-2 border-slate-400 bg-white px-6 text-xl font-bold text-slate-800 shadow-lg focus:outline-none focus-visible:ring-4 focus-visible:ring-sky-900 active:translate-y-0.5 disabled:opacity-60 ${audio.state === 'blocked' ? 'ab-glow' : ''}`}
    >
      <span aria-hidden="true" className="text-2xl">
        🔊
      </span>
      Hear Again
    </button>
  );
}
