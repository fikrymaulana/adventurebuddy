import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ChildMode } from './ChildMode.tsx';
import { readMemory, rememberMissions, rememberSession } from './device.ts';

const SESSION = '01930000-0000-7000-8000-0000000000a1';
const HUNT = '01930000-0000-7000-8000-0000000000d1';
const at = '2026-12-17T10:00:00.000Z';
const profile = (id: string, nickname: string, ageBand: string) => ({
  id,
  nickname,
  ageBand,
  preferences: {},
  createdAt: at,
  updatedAt: at,
});
const sky = profile('01930000-0000-7000-8000-0000000000c1', 'Sky', '4-5');
const rain = profile('01930000-0000-7000-8000-0000000000c2', 'Rain', '6-8');
const adventure = (id: string, title: string, ageBands: string[]) => ({
  id,
  title,
  summary: `${title} summary.`,
  ageBands,
  estimatedMinutes: 10,
  activityCategories: [],
  supervisionLevel: 'adult_nearby',
  setting: 'indoor',
});
const hunt = adventure(HUNT, 'Colour Hunt', ['4-5', '6-8']);
const bigKids = adventure('01930000-0000-7000-8000-0000000000d2', 'Big Kids Only', ['6-8']);

const view = (status = 'active', version = 1, text = 'Hello, explorer!') => ({
  session: {
    id: SESSION,
    childProfileId: sky.id,
    adventureId: HUNT,
    status,
    sessionVersion: version,
    startedAt: at,
    lastActivityAt: at,
    completedAt: null,
    expiresAt: '2026-12-18T10:00:00.000Z',
  },
  step:
    status === 'abandoned'
      ? null
      : {
          status: status === 'paused' ? 'paused' : 'active',
          interaction: { type: 'dialogue', text, continueLabel: 'Go' },
        },
});

const START = 'POST /api/v1/adventure-sessions';
const SAVED = `GET /api/v1/adventure-sessions/${SESSION}`;
let routes: Record<string, () => Response | Promise<Response>>;
let calls: { route: string; body: unknown }[];
const bodies = (route: string) =>
  calls.filter((call) => call.route === route).map((call) => call.body);

beforeEach(() => {
  calls = [];
  routes = {
    'GET /api/v1/children': () => Response.json({ items: [sky] }),
    'GET /api/v1/adventures': () => Response.json({ items: [hunt, bigKids] }),
    [START]: () => Response.json(view(), { status: 201 }),
  };
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit) => {
      const route = `${init?.method ?? 'GET'} ${url}`;
      calls.push({
        route,
        body: typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined,
      });
      return Promise.resolve(routes[route]?.() ?? new Response(null, { status: 404 }));
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
});

const bored = () => screen.findByRole('button', { name: "I'm Bored!" });
const story = () => screen.findByRole('heading', { name: 'Hello, explorer!' });

describe('child home', () => {
  it('starts an age-appropriate adventure without asking who or which', async () => {
    render(<ChildMode onExit={vi.fn()} />);
    fireEvent.click(await bored());
    await story();
    expect(bodies(START)).toEqual([{ childProfileId: sky.id, adventureId: HUNT }]);
    expect(screen.getByText('Colour Hunt')).toBeDefined();
    expect(readMemory()).toEqual({
      childId: sky.id,
      previousAdventureId: HUNT,
      session: { id: SESSION, adventureId: HUNT, missions: [] },
    });
  });

  it('shows that it is working, and a double tap starts one session', async () => {
    let answer: (response: Response) => void = () => undefined;
    routes[START] = () => new Promise<Response>((resolve) => (answer = resolve));
    render(<ChildMode onExit={vi.fn()} />);
    const button = await bored();
    act(() => {
      button.click();
      button.click();
    });
    expect(screen.getByRole('status').textContent).toContain('Finding an adventure');
    await waitFor(() => {
      expect(bodies(START)).toHaveLength(1);
    });
    answer(Response.json(view(), { status: 201 }));
    await story();
    expect(bodies(START)).toHaveLength(1);
  });

  it('asks a grown-up to set up when there is no profile, or no choice between several', async () => {
    routes['GET /api/v1/children'] = () => Response.json({ items: [] });
    render(<ChildMode onExit={vi.fn()} />);
    expect((await screen.findByRole('alert')).textContent).toBe('Ask a grown-up to add a player.');
    expect(screen.getByRole('button', { name: /press and hold to set up/ })).toBeDefined();
    cleanup();

    routes['GET /api/v1/children'] = () => Response.json({ items: [sky, rain] });
    render(<ChildMode onExit={vi.fn()} />);
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Ask a grown-up to choose who is playing.',
    );
    expect(screen.queryByRole('button', { name: "I'm Bored!" })).toBeNull();
  });

  it('says so when no adventure suits the child', async () => {
    routes['GET /api/v1/adventures'] = () => Response.json({ items: [bigKids] });
    render(<ChildMode onExit={vi.fn()} />);
    fireEvent.click(await bored());
    expect((await screen.findByRole('alert')).textContent).toContain('No adventures just now');
    expect(bodies(START)).toHaveLength(0);
  });

  it('recovers when starting fails', async () => {
    routes[START] = () => Promise.reject(new TypeError('offline'));
    render(<ChildMode onExit={vi.fn()} />);
    fireEvent.click(await bored());
    expect((await screen.findByRole('alert')).textContent).toContain('No internet');
    routes[START] = () => Response.json(view(), { status: 201 });
    fireEvent.click(await bored());
    await story();
  });

  it('asks a grown-up to sign in again when the parent session has ended', async () => {
    routes['GET /api/v1/children'] = () =>
      Response.json({ error: { code: 'unauthenticated', message: 'x' } }, { status: 401 });
    render(<ChildMode onExit={vi.fn()} />);
    expect((await screen.findByRole('alert')).textContent).toBe('Ask a grown-up to sign in again.');
  });
});

describe('an unfinished adventure', () => {
  beforeEach(() => {
    rememberSession(sky.id, { id: SESSION, adventureId: HUNT });
    rememberMissions(SESSION, ['find-red']);
  });

  it('carries on where it was, resuming a paused one', async () => {
    routes[SAVED] = () => Response.json(view('paused', 4, 'Middle.'));
    const COMMANDS = `POST /api/v1/adventure-sessions/${SESSION}/commands`;
    routes[COMMANDS] = () => Response.json(view('active', 5, 'Middle.'));
    render(<ChildMode onExit={vi.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Keep going!' }));
    await screen.findByRole('heading', { name: 'Middle.' });
    expect(bodies(COMMANDS)).toMatchObject([{ command: 'resume', expectedSessionVersion: 4 }]);
    expect(bodies(START)).toHaveLength(0);
    expect(readMemory()?.session?.missions).toEqual(['find-red']);
  });

  it('ends it before starting something new', async () => {
    routes[SAVED] = () => Response.json(view('active', 4));
    const ABANDON = `POST /api/v1/adventure-sessions/${SESSION}/abandon`;
    routes[ABANDON] = () => Response.json(view('abandoned', 5));
    render(<ChildMode onExit={vi.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Something new' }));
    await story();
    expect(calls.map((call) => call.route).filter((route) => route.startsWith('POST'))).toEqual([
      ABANDON,
      START,
    ]);
  });

  it.each([
    ['finished', () => Response.json(view('abandoned', 5))],
    ['gone', () => new Response(null, { status: 404 })],
  ])('is forgotten when it is %s on the server', async (_, reply) => {
    routes[SAVED] = reply;
    render(<ChildMode onExit={vi.fn()} />);
    await bored();
    expect(readMemory()?.session).toBeUndefined();
    expect(readMemory()?.previousAdventureId).toBe(HUNT);
  });
});
