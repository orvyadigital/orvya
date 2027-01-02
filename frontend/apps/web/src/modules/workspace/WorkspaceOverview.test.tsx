import type { ReactNode } from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { FeedbackProvider } from '@orvya/ui';
import { afterEach, expect, it, vi } from 'vitest';
import { api } from '@/lib/api';
import { todayIso } from '@/lib/format';
import { WorkspaceOverview } from './WorkspaceOverview';

vi.mock('@/lib/auth', () => ({
  ME_KEY: ['me'],
  useMe: () => ({ user: { id: 'u', name: 'Ana Lima' }, tenant: { id: 't' } }),
  usePerms: () => ({ can: () => false, canCreateActivity: () => false, readOnly: false }),
}));
vi.mock('@/app/quickAdd', () => ({ useQuickAdd: () => vi.fn() }));
vi.mock('@/modules/firstSteps/ConnectServices', () => ({ HomeConnectServices: () => null }));
// Só o resumo, que fora da lateral tem o desenho dos cards.
vi.mock('./WorkspaceLayout', () => ({
  WorkspaceLayout: ({ blocks }: { blocks: { summary: ReactNode } }) => <>{blocks.summary}</>,
}));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it('"Andamentos hoje" abre a lista pelo dia em que o andamento chegou, como o número conta', async () => {
  vi.spyOn(api, 'get').mockResolvedValue({
    commitments: { today: 0, overdue: 0, next7Days: 0 },
    matters: { newMovementsToday: 25, withoutMovements30dActive: 4, withoutMovements60dActive: 3 },
  } as never);
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <FeedbackProvider>
          <WorkspaceOverview activities={null} />
        </FeedbackProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  const link = await screen.findByRole('link', { name: /^Andamentos hoje/ });
  const query = new URLSearchParams(link.getAttribute('href')!.split('?')[1]);
  expect(JSON.parse(query.get('filters')!)).toEqual({
    status: 'ALL',
    lastMovement: { kind: 'NEW_MOVEMENT', from: todayIso(), to: todayIso() },
  });
});
