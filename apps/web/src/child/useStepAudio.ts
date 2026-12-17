import { useCallback, useEffect, useRef } from 'react';

/**
 * Plays a step's recorded audio. Audio is optional: every step is fully shown on screen, so a
 * blocked autoplay, a muted device or a failed download never stops the child. No microphone.
 */
export function useStepAudio(
  url: string | undefined,
  options: { autoplay: boolean; muted: boolean },
) {
  const audio = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    if (url === undefined) return;
    const element = new Audio(url);
    element.preload = 'auto';
    audio.current = element;
    if (options.autoplay && !options.muted) {
      // Browsers may refuse autoplay before a tap; the Repeat button still works.
      element.play().catch(() => undefined);
    }
    return () => {
      element.pause();
      audio.current = null;
    };
    // Only a new step (URL) should restart playback; mute is applied below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url]);

  useEffect(() => {
    if (audio.current) audio.current.muted = options.muted;
  }, [options.muted]);

  const replay = useCallback(() => {
    const element = audio.current;
    if (!element) return;
    element.currentTime = 0;
    element.play().catch(() => undefined);
  }, []);

  const stop = useCallback(() => {
    audio.current?.pause();
  }, []);

  return { available: url !== undefined, replay, stop };
}
