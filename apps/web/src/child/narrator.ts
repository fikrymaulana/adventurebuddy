/** `blocked`: the browser refused to start sound before a tap. */
export type NarrationState = 'idle' | 'playing' | 'blocked';

/**
 * A voice that runs on this device. Voices that use a network service are never used, so step
 * text is not sent to a speech provider.
 */
function localVoice(): SpeechSynthesisVoice | undefined {
  if (typeof speechSynthesis === 'undefined') return undefined;
  const language = document.documentElement.lang || 'en';
  const voices = speechSynthesis
    .getVoices()
    .filter((voice) => voice.localService && voice.lang.toLowerCase().startsWith(language));
  return voices.find((voice) => voice.default) ?? voices[0];
}

export const hasDeviceVoice = () => localVoice() !== undefined;

/** Voices load late in some browsers. */
export function subscribeToVoices(listener: () => void) {
  if (typeof speechSynthesis === 'undefined') return () => undefined;
  speechSynthesis.addEventListener('voiceschanged', listener);
  return () => {
    speechSynthesis.removeEventListener('voiceschanged', listener);
  };
}

/** Call during a tap: iOS only allows later speech if the first one starts inside a gesture. */
export function unlockDeviceVoice() {
  if (!hasDeviceVoice()) return;
  const silent = new SpeechSynthesisUtterance(' ');
  silent.volume = 0;
  speechSynthesis.speak(silent);
}

export interface Narrator {
  /** Plays from the start, replacing anything this narrator is already saying. */
  play: () => void;
  stop: () => void;
  setMuted: (muted: boolean) => void;
  dispose: () => void;
}

/**
 * Says one step: its recording if it has one, otherwise (or if the recording fails) the device's
 * own voice. Sound is optional, so every failure ends quietly in `idle` or `blocked`.
 */
export function createNarrator(options: {
  url: string | undefined;
  text: string;
  muted: boolean;
  onChange: (state: NarrationState) => void;
}): Narrator {
  const { url, text } = options;
  let { muted } = options;
  let disposed = false;
  let wanted = false;
  let element: HTMLAudioElement | undefined;
  /** Identifies the current utterance, so late events from a cancelled one are ignored. */
  let utterance: SpeechSynthesisUtterance | undefined;

  const change = (state: NarrationState) => {
    if (!disposed) options.onChange(state);
  };

  const silence = () => {
    if (!utterance) return;
    utterance = undefined;
    speechSynthesis.cancel();
  };

  const speak = () => {
    const voice = localVoice();
    if (!voice || muted) return;
    silence();
    const next = new SpeechSynthesisUtterance(text);
    next.voice = voice;
    next.lang = voice.lang;
    next.rate = 0.9;
    next.onstart = () => {
      if (utterance === next) change('playing');
    };
    next.onend = () => {
      if (utterance !== next) return;
      utterance = undefined;
      change('idle');
    };
    next.onerror = (event) => {
      if (utterance !== next) return;
      utterance = undefined;
      change(event.error === 'not-allowed' ? 'blocked' : 'idle');
    };
    utterance = next;
    speechSynthesis.speak(next);
  };

  /** The recording cannot be played: use the device voice from now on. */
  const recordingFailed = () => {
    if (disposed || !element) return;
    element = undefined;
    change('idle');
    if (wanted) speak();
  };

  if (url !== undefined) {
    const recording = new Audio(url);
    recording.preload = 'auto';
    recording.muted = muted;
    recording.onplaying = () => {
      change('playing');
    };
    recording.onpause = () => {
      change('idle');
    };
    recording.onended = () => {
      wanted = false;
      change('idle');
    };
    recording.onerror = recordingFailed;
    element = recording;
  }

  const stop = () => {
    wanted = false;
    element?.pause();
    silence();
    change('idle');
  };

  return {
    play: () => {
      wanted = true;
      const recording = element;
      if (!recording) {
        speak();
        return;
      }
      recording.currentTime = 0;
      recording.play().catch((error: unknown) => {
        const name = error instanceof Error ? error.name : '';
        if (name === 'NotAllowedError') change('blocked');
        // AbortError only means a newer play or a pause replaced this one.
        else if (name !== 'AbortError') recordingFailed();
      });
    },
    stop,
    setMuted: (next) => {
      muted = next;
      if (element) element.muted = next;
      if (next && utterance) {
        silence();
        change('idle');
      }
    },
    dispose: () => {
      disposed = true;
      stop();
    },
  };
}
