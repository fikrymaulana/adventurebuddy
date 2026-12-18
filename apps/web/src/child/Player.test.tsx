import type { Interaction, SessionView } from '@adventure-buddy/contracts';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HOLD_MS, HoldToExit } from './HoldToExit.tsx';
import { Player } from './Player.tsx';

const SESSION_ID = '01930000-0000-7000-8000-0000000000a1';

function view(
  interaction: Interaction,
  version = 1,
  status: SessionView['session']['status'] = 'active',
): SessionView {
  return {
    session: {
      id: SESSION_ID,
      childProfileId: '01930000-0000-7000-8000-0000000000c1',
      adventureId: '01930000-0000-7000-8000-0000000000d1',
      status,
      sessionVersion: version,
      startedAt: '2026-12-17T10:00:00.000Z',
      lastActivityAt: '2026-12-17T10:00:00.000Z',
      completedAt: null,
      expiresAt: '2026-12-18T10:00:00.000Z',
    },
    step:
      status === 'abandoned' || status === 'expired'
        ? null
        : { status: status === 'paused' ? 'paused' : 'active', interaction },
  };
}

const dialogue: Interaction = {
  type: 'dialogue',
  character: { displayName: 'Your Guide', expression: 'happy' },
  text: 'Hello, explorer!',
  continueLabel: "Let's go!",
};
const choice: Interaction = {
  type: 'choice',
  prompt: 'Which colour?',
  options: [
    { key: 'red', label: 'Red' },
    { key: 'blue', label: 'Blue' },
  ],
};
const activity: Interaction = {
  type: 'physical_activity',
  activityKey: 'find-red',
  instructions: 'Find something red.',
  doneLabel: 'I found it!',
  skipLabel: 'Skip this one',
  safety: {
    ageBands: ['4-5'],
    supervisionLevel: 'adult_nearby',
    setting: 'indoor',
    intensity: 'light',
    materials: [],
    parentNote: 'Clear the floor first.',
    stopInstruction: 'Go to your grown-up.',
  },
};

const COMMANDS = `/api/v1/adventure-sessions/${SESSION_ID}/commands`;
let replies: (() => Response | Promise<Response>)[];
let sent: Record<string, unknown>[];

beforeEach(() => {
  replies = [];
  sent = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit) => {
      if (url === COMMANDS && typeof init?.body === 'string') {
        sent.push(JSON.parse(init.body) as Record<string, unknown>);
      }
      const reply = replies.shift();
      return Promise.resolve(reply ? reply() : new Response(null, { status: 404 }));
    }),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  localStorage.clear();
});

const ok = (next: SessionView) => () => Response.json(next);

function play(initial: SessionView, onLeave = vi.fn()) {
  render(<Player initial={initial} voiceEnabled onLeave={onLeave} />);
  return onLeave;
}

describe('player', () => {
  it('sends intent with the version and a retry key, then shows the server’s next step', async () => {
    play(view(dialogue));
    expect(screen.getByRole('heading', { name: 'Hello, explorer!' })).toBeDefined();
    expect(screen.getByText('Your Guide')).toBeDefined();

    replies.push(ok(view(choice, 2)));
    fireEvent.click(screen.getByRole('button', { name: "Let's go!" }));
    expect(await screen.findByRole('heading', { name: 'Which colour?' })).toBeDefined();
    expect(sent).toEqual([
      {
        command: 'continue',
        expectedSessionVersion: 1,
        idempotencyKey: expect.stringMatching(/^[A-Za-z0-9_-]{16,64}$/) as unknown,
      },
    ]);

    replies.push(ok(view(activity, 3)));
    fireEvent.click(screen.getByRole('button', { name: 'Blue' }));
    await screen.findByRole('heading', { name: 'Find something red.' });
    expect(sent[1]).toMatchObject({ command: 'choice_selected', choiceKey: 'blue' });
  });

  it('moves the focus to each new step', async () => {
    play(view(dialogue));
    replies.push(ok(view(choice, 2)));
    fireEvent.click(screen.getByRole('button', { name: "Let's go!" }));
    const heading = await screen.findByRole('heading', { name: 'Which colour?' });
    expect(document.activeElement).toBe(heading);
  });

  it('shows the current step when its version was out of date', async () => {
    play(view(dialogue));
    replies.push(() =>
      Response.json(
        {
          error: { code: 'session_conflict', message: 'Moved on.' },
          current: view(choice, 4),
        },
        { status: 409 },
      ),
    );
    fireEvent.click(screen.getByRole('button', { name: "Let's go!" }));
    expect(await screen.findByRole('heading', { name: 'Which colour?' })).toBeDefined();
  });

  it('retries a lost request with the same key, so it cannot apply twice', async () => {
    play(view(dialogue));
    replies.push(() => Promise.reject(new TypeError('offline')));
    fireEvent.click(screen.getByRole('button', { name: "Let's go!" }));
    expect(await screen.findByText(/lost the connection/)).toBeDefined();
    // Still on the same step: nothing is skipped while offline.
    expect(screen.getByRole('heading', { name: 'Hello, explorer!' })).toBeDefined();

    replies.push(ok(view(choice, 2)));
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await screen.findByRole('heading', { name: 'Which colour?' });
    expect(sent).toHaveLength(2);
    expect(sent[1]).toEqual(sent[0]);
  });

  it('while offline, disables the step and resends a lost command once on reconnecting', async () => {
    const online = vi.spyOn(navigator, 'onLine', 'get');
    online.mockReturnValue(true);
    play(view(dialogue));
    replies.push(() => Promise.reject(new TypeError('offline')));
    fireEvent.click(screen.getByRole('button', { name: "Let's go!" }));
    await screen.findByText(/lost the connection/);

    online.mockReturnValue(false);
    act(() => {
      window.dispatchEvent(new Event('offline'));
    });
    expect(screen.getByText('Waiting for the internet… Your place is saved.')).toBeDefined();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: "Let's go!" }).disabled).toBe(
      true,
    );
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();

    // Back online: re-read the session (unchanged), then resend the same command once.
    online.mockReturnValue(true);
    replies.push(ok(view(dialogue, 1)), ok(view(choice, 2)));
    act(() => {
      window.dispatchEvent(new Event('online'));
    });
    await screen.findByRole('heading', { name: 'Which colour?' });
    expect(sent).toHaveLength(2);
    expect(sent[1]).toEqual(sent[0]);
    online.mockRestore();
  });

  it('pauses and carries on', async () => {
    play(view(dialogue));
    replies.push(ok(view(dialogue, 2, 'paused')));
    fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
    expect(await screen.findByRole('heading', { name: 'Paused' })).toBeDefined();
    expect(sent[0]).toMatchObject({ command: 'pause' });

    replies.push(ok(view(dialogue, 3)));
    fireEvent.click(screen.getByRole('button', { name: 'Carry on' }));
    await screen.findByRole('heading', { name: 'Hello, explorer!' });
    expect(sent[1]).toMatchObject({ command: 'resume', expectedSessionVersion: 2 });
  });

  it('asks before stopping, then offers a way back to the start', async () => {
    const onLeave = play(view(dialogue));
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    fireEvent.click(screen.getByRole('button', { name: 'Keep playing' }));
    expect(screen.getByRole('heading', { name: 'Hello, explorer!' })).toBeDefined();
    expect(sent).toHaveLength(0);

    replies.push(ok(view(dialogue, 2, 'abandoned')));
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    fireEvent.click(screen.getByRole('button', { name: 'Yes, stop' }));
    expect(await screen.findByRole('heading', { name: /Adventure stopped/ })).toBeDefined();
    expect(sent[0]).toMatchObject({ command: 'stop' });
    expect(screen.queryByRole('button', { name: 'Pause' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Back to the start' }));
    expect(onLeave).toHaveBeenCalledOnce();
  });

  it('shows safety guidance with every activity and offers done and skip', async () => {
    play(view(activity));
    expect(screen.getByText('Go to your grown-up.')).toBeDefined();
    expect(screen.getByText('For grown-ups')).toBeDefined();
    expect(screen.getByText('Clear the floor first.')).toBeDefined();

    replies.push(ok(view(dialogue, 2)));
    fireEvent.click(screen.getByRole('button', { name: 'Skip this one' }));
    await screen.findByRole('heading', { name: 'Hello, explorer!' });
    expect(sent[0]).toMatchObject({ command: 'activity_skipped', activityKey: 'find-red' });
  });

  it('encourages after a different answer', () => {
    play(
      view({
        type: 'question',
        prompt: 'Blue and yellow make?',
        answers: [
          { key: 'green', label: 'Green' },
          { key: 'red', label: 'Red' },
        ],
        retryMessage: 'Good thinking! Try again.',
      }),
    );
    expect(screen.getByRole('status').textContent).toBe('Good thinking! Try again.');
  });

  it('finishes with the completion text and a way back', () => {
    const onLeave = play(view({ type: 'completion', text: 'All done!' }, 7, 'completed'));
    expect(screen.getByRole('heading', { name: 'All done!' })).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull();
    expect(screen.getByTestId('companion').dataset.mood).toBe('celebrating');
    expect(screen.getByTestId('confetti')).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Another Adventure!' }));
    expect(onLeave).toHaveBeenCalledOnce();
  });

  it('offers Hear Again and sound controls only when the step has audio', () => {
    const playAudio = vi.fn(() => Promise.resolve());
    // A constructor stand-in for HTMLAudioElement; jsdom cannot play media.
    vi.stubGlobal(
      'Audio',
      vi.fn(function FakeAudio() {
        return { play: playAudio, pause: vi.fn(), preload: '', muted: false, currentTime: 0 };
      }),
    );
    play(view(dialogue));
    expect(screen.queryByRole('button', { name: 'Hear Again' })).toBeNull();
    cleanup();

    play(view({ ...dialogue, audio: { url: '/media/hello.mp3' } }));
    expect(playAudio).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole('button', { name: 'Hear Again' }));
    expect(playAudio).toHaveBeenCalledTimes(2);
    expect(screen.getByRole('button', { name: 'Sound off' })).toBeDefined();
  });
});

describe('step screens', () => {
  it('introduces the adventure on its first step only', async () => {
    const adventure = {
      id: '01930000-0000-7000-8000-0000000000d1',
      title: 'Colour Hunt',
      summary: 'A short hunt.',
      ageBands: ['4-5' as const],
      estimatedMinutes: 10,
      activityCategories: [],
      supervisionLevel: 'adult_participates' as const,
      setting: 'outdoor' as const,
    };
    render(
      <Player initial={view(dialogue)} voiceEnabled adventure={adventure} onLeave={vi.fn()} />,
    );
    expect(screen.getByText('Colour Hunt')).toBeDefined();
    expect(screen.getByText(/A grown-up joins in\. Outdoors\. About 10 minutes\./)).toBeDefined();

    replies.push(ok(view({ ...dialogue, text: 'Later on.' }, 2)));
    fireEvent.click(screen.getByRole('button', { name: "Let's go!" }));
    await screen.findByRole('heading', { name: 'Later on.' });
    expect(screen.queryByText('Colour Hunt')).toBeNull();
  });

  it('counts missions from the steps the server returns', async () => {
    const second = { ...activity, activityKey: 'find-blue', instructions: 'Find something blue.' };
    play(view(activity));
    expect(screen.getByRole('img', { name: 'Mission 1' })).toBeDefined();
    expect(screen.queryAllByTestId('mission-star')).toHaveLength(0);

    // The same mission again (a conflict, say) is not progress.
    replies.push(ok(view(activity, 2)));
    fireEvent.click(screen.getByRole('button', { name: 'I found it!' }));
    await waitFor(() => {
      expect(screen.getByRole<HTMLButtonElement>('button', { name: 'I found it!' }).disabled).toBe(
        false,
      );
    });
    expect(screen.getByRole('img', { name: 'Mission 1' })).toBeDefined();

    replies.push(ok(view(second, 3)));
    fireEvent.click(screen.getByRole('button', { name: 'I found it!' }));
    await screen.findByRole('heading', { name: 'Find something blue.' });
    expect(screen.queryByRole('heading', { name: 'Find something red.' })).toBeNull();
    expect(screen.getByRole('img', { name: 'Mission 2' })).toBeDefined();
    expect(screen.getAllByTestId('mission-star')).toHaveLength(1);
  });

  it('sends one command for a double tap', async () => {
    play(view(activity));
    let answer: (response: Response) => void = () => undefined;
    replies.push(() => new Promise<Response>((resolve) => (answer = resolve)));
    const done = screen.getByRole('button', { name: 'I found it!' });
    act(() => {
      // Both land before React can disable the button.
      done.click();
      done.click();
    });
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ command: 'activity_completed', activityKey: 'find-red' });
    answer(Response.json(view(dialogue, 2)));
    await screen.findByRole('heading', { name: 'Hello, explorer!' });
    expect(sent).toHaveLength(1);
  });
});

describe('hold to exit', () => {
  it('exits only after a sustained press', () => {
    vi.useFakeTimers();
    const onExit = vi.fn();
    render(<HoldToExit onExit={onExit} />);
    const button = screen.getByRole('button', { name: /press and hold/ });

    fireEvent.click(button);
    fireEvent.pointerDown(button);
    act(() => {
      vi.advanceTimersByTime(HOLD_MS / 2);
    });
    fireEvent.pointerUp(button);
    act(() => {
      vi.advanceTimersByTime(HOLD_MS);
    });
    expect(onExit).not.toHaveBeenCalled();

    fireEvent.keyDown(button, { key: ' ' });
    act(() => {
      vi.advanceTimersByTime(HOLD_MS);
    });
    expect(onExit).toHaveBeenCalledOnce();
  });
});
