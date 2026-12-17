import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App.tsx';

const user = {
  id: '01930000-0000-7000-8000-000000000001',
  email: 'parent@example.test',
  createdAt: '2026-12-17T10:00:00.000Z',
};
const child = {
  id: '01930000-0000-7000-8000-0000000000c1',
  nickname: 'Sky',
  ageBand: '4-5',
  preferences: {},
  createdAt: '2026-12-17T10:00:00.000Z',
  updatedAt: '2026-12-17T10:00:00.000Z',
};
const unauthenticated = () =>
  Response.json(
    { error: { code: 'unauthenticated', message: 'Please sign in to continue.' } },
    { status: 401 },
  );

type Handler = (init: RequestInit | undefined) => Response;
interface Call {
  method: string;
  url: string;
  headers: Record<string, string>;
  body: unknown;
}

let routes: Record<string, Handler>;
let calls: Call[];

/** Routes `fetch` by "METHOD /path" and records every request. */
beforeEach(() => {
  calls = [];
  routes = {
    'GET /api/v1/health/ready': () =>
      Response.json({ status: 'ready', checks: { database: 'ok' } }),
    'GET /api/v1/auth/me': unauthenticated,
  };
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      calls.push({
        method,
        url,
        headers: (init?.headers ?? {}) as Record<string, string>,
        body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
      });
      const handler = routes[`${method} ${url}`];
      return Promise.resolve(handler ? handler(init) : new Response(null, { status: 404 }));
    }),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function fillSignIn(email: string, password: string) {
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: email } });
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: password } });
}

describe('parent sign in', () => {
  it('shows the sign-in form when nobody is signed in', async () => {
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Parent sign in' })).toBeTruthy();
  });

  it('signs in and shows the dashboard with the children', async () => {
    routes['POST /api/v1/auth/login'] = () => Response.json(user);
    routes['GET /api/v1/children'] = () => Response.json({ items: [child] });
    render(<App />);
    await screen.findByRole('heading', { name: 'Parent sign in' });

    fillSignIn('parent@example.test', 'correct horse battery');
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByRole('heading', { name: 'Your children' })).toBeTruthy();
    expect(await screen.findByText('Sky')).toBeTruthy();
    const loginCall = calls.find((call) => call.url === '/api/v1/auth/login');
    expect(loginCall?.body).toEqual({
      email: 'parent@example.test',
      password: 'correct horse battery',
    });
    expect(loginCall?.headers['content-type']).toBe('application/json');
  });

  it("shows the server's message when sign-in fails", async () => {
    routes['POST /api/v1/auth/login'] = () =>
      Response.json(
        {
          error: {
            code: 'invalid_credentials',
            message: 'That email and password do not match.',
          },
        },
        { status: 401 },
      );
    render(<App />);
    await screen.findByRole('heading', { name: 'Parent sign in' });
    fillSignIn('parent@example.test', 'wrong password');
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect((await screen.findByRole('alert')).textContent).toBe(
      'That email and password do not match.',
    );
  });

  it('creates an account', async () => {
    routes['POST /api/v1/auth/register'] = () => Response.json(user, { status: 201 });
    routes['GET /api/v1/children'] = () => Response.json({ items: [] });
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Create a new account' }));
    expect(screen.getByRole('heading', { name: 'Create a parent account' })).toBeTruthy();
    fillSignIn('parent@example.test', 'correct horse battery');
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }));
    expect(await screen.findByText('No profiles yet. Add one below.')).toBeTruthy();
  });
});

describe('parent dashboard', () => {
  beforeEach(() => {
    routes['GET /api/v1/auth/me'] = () => Response.json(user);
  });

  it('adds a child profile', async () => {
    routes['GET /api/v1/children'] = () => Response.json({ items: [] });
    routes['POST /api/v1/children'] = () =>
      Response.json({ ...child, nickname: 'Rain', ageBand: '6-8' }, { status: 201 });
    render(<App />);
    fireEvent.change(await screen.findByLabelText('Nickname'), { target: { value: 'Rain' } });
    fireEvent.change(screen.getByLabelText('Age'), { target: { value: '6-8' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add child' }));

    const list = await screen.findByRole('list', { name: 'Child profiles' });
    expect(within(list).getByText('Rain')).toBeTruthy();
    expect(within(list).getByText('Ages 6–8')).toBeTruthy();
    expect(calls.find((call) => call.method === 'POST')?.body).toEqual({
      nickname: 'Rain',
      ageBand: '6-8',
    });
  });

  it('asks for confirmation before removing a profile', async () => {
    routes['GET /api/v1/children'] = () => Response.json({ items: [child] });
    routes[`DELETE /api/v1/children/${child.id}`] = () => new Response(null, { status: 204 });
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Remove Sky' }));
    expect(calls.some((call) => call.method === 'DELETE')).toBe(false);

    fireEvent.click(screen.getByRole('button', { name: 'Remove Sky' }));
    expect(await screen.findByText('No profiles yet. Add one below.')).toBeTruthy();
    expect(calls.filter((call) => call.method === 'DELETE')).toHaveLength(1);
  });

  it('signs out without sending an empty JSON body', async () => {
    routes['GET /api/v1/children'] = () => Response.json({ items: [] });
    routes['POST /api/v1/auth/logout'] = () => new Response(null, { status: 204 });
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Sign out' }));
    expect(await screen.findByRole('heading', { name: 'Parent sign in' })).toBeTruthy();
    const logoutCall = calls.find((call) => call.url === '/api/v1/auth/logout');
    expect(logoutCall?.headers['content-type']).toBeUndefined();
  });

  it('returns to sign in when the session has expired', async () => {
    routes['GET /api/v1/children'] = unauthenticated;
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Parent sign in' })).toBeTruthy();
  });

  it('rejects a response that breaks the contract', async () => {
    routes['GET /api/v1/children'] = () =>
      Response.json({ items: [{ ...child, birthDate: '2020-01-01' }] });
    render(<App />);
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Something went wrong. Please try again.',
    );
    expect(screen.queryByText('Sky')).toBeNull();
  });
});

describe('child mode', () => {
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

  beforeEach(() => {
    routes['GET /api/v1/auth/me'] = () => Response.json(user);
    routes['GET /api/v1/children'] = () => Response.json({ items: [child] });
    routes['GET /api/v1/adventures'] = () =>
      Response.json({
        items: [
          adventure('01930000-0000-7000-8000-0000000000d1', 'Colour Hunt', ['4-5', '6-8']),
          adventure('01930000-0000-7000-8000-0000000000d2', 'Big Kids Only', ['6-8']),
        ],
      });
    routes['POST /api/v1/adventure-sessions'] = () =>
      Response.json(
        {
          session: {
            id: '01930000-0000-7000-8000-0000000000a1',
            childProfileId: child.id,
            adventureId: '01930000-0000-7000-8000-0000000000d1',
            status: 'active',
            sessionVersion: 1,
            startedAt: '2026-12-17T10:00:00.000Z',
            lastActivityAt: '2026-12-17T10:00:00.000Z',
            completedAt: null,
            expiresAt: '2026-12-18T10:00:00.000Z',
          },
          step: {
            status: 'active',
            interaction: { type: 'dialogue', text: 'Hello, explorer!', continueLabel: 'Go' },
          },
        },
        { status: 201 },
      );
  });

  it('hands the device to a child without any parent controls', async () => {
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Start child mode' }));

    expect(await screen.findByRole('heading', { name: 'Who is playing?' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Sign out' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Remove/ })).toBeNull();
    expect(document.querySelectorAll('a')).toHaveLength(0);

    fireEvent.click(screen.getByRole('button', { name: 'Sky' }));
    const list = await screen.findByRole('list', { name: 'Adventures' });
    // Only adventures for the child's age band are offered.
    expect(within(list).getAllByRole('button')).toHaveLength(1);

    fireEvent.click(within(list).getByRole('button', { name: /Colour Hunt/ }));
    expect(await screen.findByRole('heading', { name: 'Hello, explorer!' })).toBeTruthy();
    expect(calls.find((call) => call.url === '/api/v1/adventure-sessions')?.body).toEqual({
      childProfileId: child.id,
      adventureId: '01930000-0000-7000-8000-0000000000d1',
    });
    expect(screen.queryByRole('button', { name: /press and hold/ })).toBeNull();
  });
});
