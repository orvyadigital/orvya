import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { FeedbackProvider, useFileSources } from '@orvya/ui';
import { api } from '@/lib/api';
import { DriveProvider } from './DriveProvider';
import { DRIVE_SERVICES } from './services';

vi.mock('@/lib/auth', () => ({
  useMe: () => ({ user: { id: 'u1' }, tenant: { id: 't1' }, sessionKind: 'APP' }),
}));

const Sources = () => (
  <ul>
    {useFileSources().map((source) => (
      <li key={source.key}>{source.label}</li>
    ))}
  </ul>
);

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it('os menus de anexo oferecem só as contas conectadas', async () => {
  const account = { enabled: true, email: null, name: null, connectedAt: null, status: null };
  vi.spyOn(api, 'get').mockImplementation(
    async (path) =>
      ({ ...account, connected: String(path).startsWith(`${DRIVE_SERVICES.dropbox.api}/`) }) as never,
  );
  render(
    <QueryClientProvider client={new QueryClient()}>
      <FeedbackProvider>
        <MemoryRouter>
          <DriveProvider>
            <Sources />
          </DriveProvider>
        </MemoryRouter>
      </FeedbackProvider>
    </QueryClientProvider>,
  );
  expect(await screen.findByText(DRIVE_SERVICES.dropbox.name)).toBeTruthy();
  expect(screen.getAllByRole('listitem')).toHaveLength(1);
});
