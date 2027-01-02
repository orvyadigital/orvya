import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { FeedbackProvider } from '@orvya/ui';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { OdsProvider } from '../client';
import UserPage from './UserPage';

const perms = vi.hoisted(() => ({ canWrite: true }));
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
  perms.canWrite = true;
});

const USER = {
  id: 7,
  name: 'Ana Souza',
  email: 'ana@example.test',
  avatar_url: null,
  role: 'admin',
  status: 'active',
  is_superadmin: false,
  account_id: 1,
  account: 'Silva Contabilidade',
  last_login_at: null,
  created_at: '2026-12-01',
  email_verified_at: null,
  timezone: null,
  plan: null,
  account_status: 'active',
};

function open(patch: object = {}) {
  http.get.mockResolvedValue({
    props: {
      user: { ...USER, ...patch },
      stats: { sessions: 0, envelopes_sent: 0, envelopes_month: 0 },
      sessions: [],
      featureRows: [],
      activity: [],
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
    },
  });
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/superadmin/odsign/accounts/users/7']}>
        <FeedbackProvider>
          <OdsProvider
            connection={{
              state: 'on',
              url: 'https://odsign.test',
              keyId: 'k',
              person: null,
              modules: ['accounts', 'users'],
              message: null,
            }}
          >
            <Routes>
              <Route path="/superadmin/odsign/accounts/users" element={<p>Lista de usuários</p>} />
              <Route path="/superadmin/odsign/accounts/users/:id" element={<UserPage />} />
            </Routes>
          </OdsProvider>
        </FeedbackProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const menu = () => screen.getAllByRole('menuitem').map((item) => item.textContent);

it('quem só consulta tem no perfil o acesso de atendimento, e nada que mude a pessoa', async () => {
  perms.canWrite = false;
  open();
  fireEvent.click(await screen.findByRole('button', { name: 'Ações' }));
  expect(menu()).toEqual(['Acessar para atendimento']);
});

it('sem nenhuma ação para quem só consulta, o botão não aparece', async () => {
  perms.canWrite = false;
  open({ status: 'blocked' });
  expect(await screen.findByRole('heading', { level: 1, name: 'Ana Souza' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Ações' })).toBeNull();
});

it('quem pode mudar continua com todas as ações', async () => {
  open();
  fireEvent.click(await screen.findByRole('button', { name: 'Ações' }));
  expect(menu()).toEqual([
    'Editar',
    'Acessar para atendimento',
    'Enviar link de senha',
    'Encerrar sessões',
    'Excluir',
    'Promover à equipe do ODSign',
  ]);
});

it('depois de excluir a pessoa, a página dela dá lugar à lista de usuários', async () => {
  http.response.mockResolvedValue({
    json: () => Promise.resolve({ ok: true, message: 'Usuário excluído.', flash: {} }),
  });
  open();
  fireEvent.click(await screen.findByRole('button', { name: 'Ações' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Excluir' }));
  fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Excluir' }));
  expect(await screen.findByText('Lista de usuários')).toBeTruthy();
  expect(http.response).toHaveBeenCalledWith('DELETE', '/superadmin/odsign/data/usuarios/7', {});
});
