import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ServerStatus } from './ServerStatus.tsx';

function stubFetch(implementation: () => Promise<Response>) {
  vi.stubGlobal('fetch', vi.fn(implementation));
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('ServerStatus', () => {
  it('shows that the server is ready', async () => {
    stubFetch(() =>
      Promise.resolve(Response.json({ status: 'ready', checks: { database: 'ok' } })),
    );
    render(<ServerStatus />);
    expect(await screen.findByText('Server ready')).toBeTruthy();
  });

  it('shows unavailable when the API reports not ready', async () => {
    stubFetch(() =>
      Promise.resolve(
        Response.json(
          { status: 'not_ready', checks: { database: 'unavailable' } },
          { status: 503 },
        ),
      ),
    );
    render(<ServerStatus />);
    expect(await screen.findByText('Server unavailable')).toBeTruthy();
  });

  it('shows unavailable when the API is unreachable', async () => {
    stubFetch(() => Promise.reject(new TypeError('Failed to fetch')));
    render(<ServerStatus />);
    expect(await screen.findByText('Server unavailable')).toBeTruthy();
  });

  it('treats a response that breaks the contract as unavailable', async () => {
    stubFetch(() => Promise.resolve(Response.json({ status: 'ready' })));
    render(<ServerStatus />);
    expect(await screen.findByText('Server unavailable')).toBeTruthy();
  });
});
