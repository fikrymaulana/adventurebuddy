import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useStepAudio } from './useStepAudio.ts';

class FakeUtterance {
  onstart?: () => void;
  onend?: () => void;
  onerror?: (event: { error: string }) => void;
  readonly text: string;
  constructor(text: string) {
    this.text = text;
  }
}
class FakeAudio {
  static made: FakeAudio[] = [];
  static refuse: string | undefined;
  onplaying?: () => void;
  onerror?: () => void;
  muted = false;
  currentTime = 5;
  pause = vi.fn();
  play = vi.fn(() =>
    FakeAudio.refuse
      ? Promise.reject(Object.assign(new Error('no'), { name: FakeAudio.refuse }))
      : Promise.resolve(),
  );
  constructor() {
    FakeAudio.made.push(this);
  }
}

let spoken: FakeUtterance[];
const cancel = vi.fn();
function deviceVoices(voices: { localService: boolean; lang: string; default: boolean }[]) {
  vi.stubGlobal('SpeechSynthesisUtterance', FakeUtterance);
  vi.stubGlobal('speechSynthesis', {
    getVoices: () => voices,
    speak: (utterance: FakeUtterance) => spoken.push(utterance),
    cancel,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  });
}
const local = { localService: true, lang: 'en-GB', default: true };

beforeEach(() => {
  spoken = [];
  cancel.mockClear();
  FakeAudio.made = [];
  FakeAudio.refuse = undefined;
  vi.stubGlobal('Audio', FakeAudio);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

interface Step {
  url: string | undefined;
  text: string;
  muted?: boolean;
  autoplay?: boolean;
}
const narrate = (first: Step) =>
  renderHook(
    ({ url, text, muted = false, autoplay = true }: Step) =>
      useStepAudio({ url, text }, { autoplay, muted }),
    { initialProps: first },
  );

describe('recordings', () => {
  it('plays once, reports that it is playing, and stops when the step changes', () => {
    deviceVoices([local]);
    const { result, rerender } = narrate({ url: '/a.mp3', text: 'A' });
    const [first] = FakeAudio.made;
    expect(first?.play).toHaveBeenCalledOnce();
    act(() => first?.onplaying?.());
    expect(result.current.state).toBe('playing');

    rerender({ url: '/b.mp3', text: 'B' });
    expect(first?.pause).toHaveBeenCalled();
    expect(FakeAudio.made).toHaveLength(2);
    // Late events from the old step change nothing.
    act(() => first?.onplaying?.());
    expect(result.current.state).toBe('idle');
    expect(spoken).toHaveLength(0);
  });

  it('reports a blocked autoplay, and Hear Again starts it from the beginning', async () => {
    FakeAudio.refuse = 'NotAllowedError';
    const { result } = narrate({ url: '/a.mp3', text: 'A' });
    await act(() => Promise.resolve());
    expect(result.current.state).toBe('blocked');
    FakeAudio.refuse = undefined;
    act(() => {
      result.current.replay();
    });
    expect(FakeAudio.made[0]?.play).toHaveBeenCalledTimes(2);
    expect(FakeAudio.made[0]?.currentTime).toBe(0);
  });

  it('falls back once to the device voice when the file fails', async () => {
    deviceVoices([local]);
    FakeAudio.refuse = 'NotSupportedError';
    narrate({ url: '/a.mp3', text: 'A' });
    act(() => FakeAudio.made[0]?.onerror?.());
    await act(() => Promise.resolve());
    expect(spoken.map((utterance) => utterance.text)).toEqual(['A']);
  });

  it('carries on silently when the file fails and there is no voice', async () => {
    FakeAudio.refuse = 'NotSupportedError';
    const { result } = narrate({ url: '/a.mp3', text: 'A' });
    await act(() => Promise.resolve());
    expect(result.current.state).toBe('idle');
  });
});

describe('device voice', () => {
  it('reads a step that has no recording, and silences it on the next step', () => {
    deviceVoices([local]);
    const { result, rerender } = narrate({ url: undefined, text: 'A' });
    act(() => spoken[0]?.onstart?.());
    expect(result.current).toMatchObject({ available: true, state: 'playing' });
    rerender({ url: undefined, text: 'B' });
    expect(cancel).toHaveBeenCalled();
    expect(spoken.map((utterance) => utterance.text)).toEqual(['A', 'B']);
  });

  it('never uses a voice that needs the network', () => {
    deviceVoices([{ ...local, localService: false }]);
    const { result } = narrate({ url: undefined, text: 'A' });
    expect(result.current.available).toBe(false);
    expect(spoken).toHaveLength(0);
  });

  it('respects mute and the parent’s voice setting', () => {
    deviceVoices([local]);
    const { result, rerender } = narrate({ url: undefined, text: 'A', autoplay: false });
    expect(spoken).toHaveLength(0);
    act(() => {
      result.current.replay();
    });
    expect(spoken).toHaveLength(1);
    rerender({ url: undefined, text: 'A', autoplay: false, muted: true });
    expect(cancel).toHaveBeenCalled();
    act(() => {
      result.current.replay();
    });
    expect(spoken).toHaveLength(1);
  });
});
