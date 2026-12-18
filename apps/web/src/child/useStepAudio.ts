import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import {
  createNarrator,
  hasDeviceVoice,
  subscribeToVoices,
  type NarrationState,
  type Narrator,
} from './narrator.ts';

export interface StepAudio {
  /** Something can be played: a recording, or a voice on this device. */
  available: boolean;
  state: NarrationState;
  replay: () => void;
  stop: () => void;
}

/**
 * Says a step aloud. Audio is optional: every step is fully shown on screen, so a blocked
 * autoplay, a muted device or a failed download never stops the child. No microphone.
 */
export function useStepAudio(
  source: { url: string | undefined; text: string },
  options: { autoplay: boolean; muted: boolean },
): StepAudio {
  const { url, text } = source;
  const narrator = useRef<Narrator | null>(null);
  const [state, setState] = useState<NarrationState>('idle');
  const voice = useSyncExternalStore(subscribeToVoices, hasDeviceVoice, () => false);
  const available = text !== '' && (url !== undefined || voice);
  // A recording already covers its step, so changed text only matters to the device voice.
  const spoken = url === undefined ? text : '';

  useEffect(() => {
    if (!available) return;
    const current = createNarrator({ url, text, muted: options.muted, onChange: setState });
    narrator.current = current;
    if (options.autoplay && !options.muted) current.play();
    return () => {
      current.dispose();
      narrator.current = null;
      setState('idle');
    };
    // Only a new step should restart playback; mute is applied below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url, spoken, available]);

  useEffect(() => {
    narrator.current?.setMuted(options.muted);
  }, [options.muted]);

  const replay = useCallback(() => {
    narrator.current?.play();
  }, []);
  const stop = useCallback(() => {
    narrator.current?.stop();
  }, []);

  return { available, state, replay, stop };
}
