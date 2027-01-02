import { cleanup, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { FeedbackProvider } from '@orvya/ui';
import { api } from '@/lib/api';
import { WebhooksPanel } from './WebhooksPanel';

vi.mock('@/lib/auth', () => ({
  useMe: () => ({
    user: {
      id: 'operator',
      platformRole: 'SUPER_ADMIN',
      platformAreas: ['BILLING'],
      isPrimarySuperAdmin: false,
    },
    memberships: [],
  }),
}));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const EVENT = {
  id: 'evt1',
  provider: 'ASAAS',
  scope: 'PLATFORM',
  tenant: null,
  eventType: 'PAYMENT_RECEIVED',
  externalId: 'ext1',
  paymentRef: null,
  status: 'PROCESSED',
  attempts: 1,
  error: null,
  receivedAt: '2026-12-10T12:00:00.000Z',
  processedAt: null,
  payload: {},
};
const HEALTH = { mode: 'PRODUCTION', enabled: true, interrupted: false, lastEventAt: null, failed24h: 0 };

function show(url: string, { event = {}, health = {} }: { event?: object; health?: object } = {}) {
  vi.spyOn(api, 'get').mockImplementation(
    async (path) =>
      (path === '/superadmin/billing/asaas/webhook-status'
        ? { ...HEALTH, ...health }
        : path === '/superadmin/billing/webhook-events'
          ? { data: [], page: 1, pageSize: 30, total: 0 }
          : { ...EVENT, ...event }) as never,
  );
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <FeedbackProvider>
        <MemoryRouter initialEntries={[url]}>
          <WebhooksPanel />
        </MemoryRouter>
      </FeedbackProvider>
    </QueryClientProvider>,
  );
}

it.each([
  ['ASAAS', 'Asaas'],
  ['EFI', 'Efí Bank'],
  ['ASAAS_RECONCILE', 'Conferência automática'],
  ['EFI_RECONCILE', 'Conferência automática'],
])('o detalhe diz quem gerou a notificação (%s)', async (provider, label) => {
  show('/?eventId=evt1', { event: { provider } });
  const dialog = within(await screen.findByRole('dialog'));
  expect(await dialog.findByText(label)).toBeTruthy();
});

it('sem a chave do provedor, mostra que está desconectado e não oferece liberar o envio', async () => {
  show('/', { health: { mode: 'DISCONNECTED', enabled: null, interrupted: null } });
  expect(await screen.findByText('Desconectado')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Liberar envio no provedor' })).toBeNull();
  cleanup();
  show('/');
  expect(await screen.findByText('Produção')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Liberar envio no provedor' })).toBeTruthy();
});
