import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { FeedbackProvider } from '@orvya/ui';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { OdsProvider } from '../client';
import AccountPage from './AccountPage';

const perms = vi.hoisted(() => ({ canWrite: true, canBillingRead: true, canPlatform: true }));
vi.mock('../../ui', async (original) => ({
  ...(await original<typeof import('../../ui')>()),
  useSaPerms: () => perms,
}));
const http = vi.hoisted(() => ({ get: vi.fn(), response: vi.fn() }));
vi.mock('@/lib/api', async (original) => {
  const real = await original<typeof import('@/lib/api')>();
  return { ...real, api: { ...real.api, get: http.get, response: http.response } };
});
afterEach(() => {
  cleanup();
  http.response.mockReset();
  Object.assign(perms, { canWrite: true, canBillingRead: true, canPlatform: true });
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

const ANA = {
  id: 7,
  name: 'Ana Souza',
  email: 'ana@example.test',
  avatar_url: null,
  role: 'admin',
  status: 'active',
  is_superadmin: false,
  account_id: 1,
  last_login_at: null,
};

function open(patch: object = {}, tab = 'billing') {
  http.get.mockResolvedValue({ props: { ...PROPS, ...patch } });
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[`/superadmin/odsign/accounts/1?tab=${tab}`]}>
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

const openMenu = async (name: string) => fireEvent.click(await screen.findByRole('button', { name }));
const menu = () => screen.getAllByRole('menuitem').map((item) => item.textContent);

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

it('com uma ação da cobrança em andamento, as outras esperam a resposta', async () => {
  http.response.mockReturnValue(new Promise(() => {}));
  open({
    payments: [
      {
        id: 9,
        account: 'Silva Contabilidade',
        account_id: 1,
        value: 100,
        due_date: '2026-12-10',
        status: 'overdue',
        status_label: 'Vencida',
        billing_type: 'BOLETO',
        description: 'Implantação',
        invoice_url: 'https://pagamento.test/9',
        asaas: true,
      },
    ],
  });
  await openMenu('Ações da cobrança de 10/12/2026');
  fireEvent.click(screen.getByRole('menuitem', { name: 'Reenviar link' }));
  const dialog = within(await screen.findByRole('dialog', { name: 'Reenviar o link da cobrança?' }));
  expect(dialog.getByText('contato@example.test')).toBeTruthy();
  expect(http.response).not.toHaveBeenCalled();
  fireEvent.click(dialog.getByRole('button', { name: 'Reenviar link' }));
  await waitFor(() => expect(http.response).toHaveBeenCalledTimes(1));
  await openMenu('Ações da cobrança de 10/12/2026');
  const waits = (name: string) =>
    screen.getByRole('menuitem', { name }).getAttribute('aria-disabled') === 'true';
  for (const name of ['Reenviar link', 'Marcar como paga', 'Cancelar cobrança'])
    expect(waits(name), name).toBe(true);
  expect(waits('Abrir link de pagamento')).toBe(false);
});

it('o link de senha só sai depois de confirmar quem vai receber', async () => {
  http.response.mockReturnValue(new Promise(() => {}));
  open({ users: [ANA] }, 'users');
  await openMenu('Ações para Ana Souza');
  fireEvent.click(screen.getByRole('menuitem', { name: 'Enviar link de senha' }));
  const dialog = within(
    await screen.findByRole('dialog', { name: 'Enviar o link de senha para Ana Souza?' }),
  );
  expect(dialog.getByText('ana@example.test')).toBeTruthy();
  expect(http.response).not.toHaveBeenCalled();
  fireEvent.click(dialog.getByRole('button', { name: 'Enviar link' }));
  await waitFor(() => expect(http.response).toHaveBeenCalledTimes(1));
  expect(http.response.mock.calls[0]![1]).toContain('/usuarios/7/senha-link');
});

it('quem só consulta abre pela conta o acesso de atendimento, sem nada que mude a conta', async () => {
  Object.assign(perms, { canWrite: false, canPlatform: false });
  open({
    account: { ...PROPS.account, can_extend_free: true, admin: { id: 7, name: 'Ana Souza', refusal: null } },
  });
  await openMenu('Ações');
  expect(menu()).toEqual(['Acessar para atendimento', 'Ver usuários na lista geral']);
  fireEvent.click(screen.getByRole('menuitem', { name: 'Acessar para atendimento' }));
  expect(await screen.findByRole('dialog', { name: 'Entrar como "Ana Souza"?' })).toBeTruthy();
});

it('quem só consulta abre pela pessoa da conta o perfil e o acesso de atendimento', async () => {
  perms.canWrite = false;
  open({ users: [ANA] }, 'users');
  await openMenu('Ações para Ana Souza');
  expect(menu()).toEqual(['Abrir perfil', 'Acessar para atendimento']);
  expect(screen.queryByRole('button', { name: 'Adicionar usuário' })).toBeNull();
});

it('o nome leva ao perfil da pessoa e, de quem é da equipe, à Equipe', async () => {
  const davi = { ...ANA, id: 8, name: 'Davi Rocha', is_superadmin: true };
  open({ users: [ANA, davi] }, 'users');
  const page = async (name: string) => (await screen.findByRole('link', { name })).getAttribute('href');
  expect(await page('Ana Souza')).toBe('/superadmin/odsign/accounts/users/7');
  expect(await page('Davi Rocha')).toBe('/superadmin/team?tab=odsign&user=8');
});

it('quem pode mudar a conta continua com todas as ações da pessoa', async () => {
  open({ users: [ANA] }, 'users');
  await openMenu('Ações para Ana Souza');
  expect(menu()).toEqual([
    'Abrir perfil',
    'Editar',
    'Acessar para atendimento',
    'Enviar link de senha',
    'Encerrar sessões',
    'Excluir',
  ]);
});
