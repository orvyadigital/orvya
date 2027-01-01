import { cleanup, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { FeedbackProvider } from '@orvya/ui';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { OdsProvider } from '../client';
import AccountPage from './AccountPage';

const perms = vi.hoisted(() => ({ canWrite: true, canBillingRead: true }));
vi.mock('../../ui', async (original) => ({
  ...(await original<typeof import('../../ui')>()),
  useSaPerms: () => perms,
}));
const http = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock('@/lib/api', async (original) => {
  const real = await original<typeof import('@/lib/api')>();
  return { ...real, api: { ...real.api, get: http.get } };
});
afterEach(() => {
  cleanup();
  perms.canBillingRead = true;
});

const PROPS = {
  account: {
    id: 1,
    name: 'Silva Contabilidade',
    document: null,
    email: 'contato@example.test',
    status: 'active',
    plan: 'Gratuito',
    plan_id: 1,
    custom_limits: {},
    created_at: '2026-12-01',
    suspended_at: null,
    admin: null,
    subscription: null,
    mrr: null,
    situation: { label: 'Ativa', tone: 'success', reason: null },
    last_access_at: null,
    trial_ended: false,
    free_until: null,
    free_ended: false,
    can_extend_free: false,
    awaiting_plan: false,
    signup_origin: null,
  },
  usage: {
    users: 0,
    max_users: null,
    envelopes_month: 0,
    envelopes_total: 0,
    max_envelopes_month: null,
    storage_mb: 0,
    whatsapp_month: 0,
    max_whatsapp_month: null,
    sms_month: 0,
    max_sms_month: null,
    links: null,
  },
  users: [],
  payments: [],
  featureRows: [],
  timeline: [],
  plans: [],
  subscriptionPlans: [],
  usageBilling: null,
  roles: {},
  can: {
    accounts: true,
    users: true,
    team: true,
    billing: true,
    plans: true,
    support: true,
    links: true,
  },
};

function open() {
  http.get.mockResolvedValue({ props: PROPS });
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/superadmin/odsign/accounts/1?tab=billing']}>
        <FeedbackProvider>
          <OdsProvider
            connection={{
              state: 'on',
              url: 'https://odsign.test',
              keyId: 'k',
              person: null,
              modules: ['accounts', 'billing'],
              message: null,
            }}
          >
            <Routes>
              <Route path="/superadmin/odsign/accounts/:id" element={<AccountPage />} />
            </Routes>
          </OdsProvider>
        </FeedbackProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

it('com a área Cobrança, a aba Faturas deixa cobrar', async () => {
  open();
  expect(await screen.findByRole('button', { name: 'Cobrança avulsa' })).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Ver em Cobranças' })).toBeTruthy();
});

it('sem a área Cobrança neste painel, os botões não aparecem, mesmo com o módulo no ODSign', async () => {
  perms.canBillingRead = false;
  open();
  expect(await screen.findByText('Nenhuma cobrança')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Cobrança avulsa' })).toBeNull();
  expect(screen.queryByRole('link', { name: 'Ver em Cobranças' })).toBeNull();
});
