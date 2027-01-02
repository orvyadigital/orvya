import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { FeedbackProvider } from '@orvya/ui';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { OdsProvider } from '../client';
import ActivityPage from './ActivityPage';

const auth = vi.hoisted(() => ({ areas: ['PLATFORM', 'CLIENTS'] }));
vi.mock('@/lib/auth', () => ({
  useMe: () => ({
    user: {
      id: 'admin',
      platformRole: 'SUPER_ADMIN',
      platformAreas: auth.areas,
      isPrimarySuperAdmin: false,
    },
  }),
}));
const http = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock('@/lib/api', async (original) => {
  const real = await original<typeof import('@/lib/api')>();
  return { ...real, api: { ...real.api, get: http.get } };
});

const log = (id: number, patch: object = {}) => ({
  id,
  user: 'Ana Souza',
  email: 'ana@odsign.test',
  avatar_url: null,
  action: 'updated',
  action_label: 'alterou',
  target_type: 'User',
  target_id: 7,
  target_team: false,
  target_label: 'usuário',
  description: 'Bruno Lima',
  changes: { phone: '11 99999-0000' },
  ip: '192.0.2.1',
  impersonated: false,
  created_at: '2026-12-31T10:00:00Z',
  ...patch,
});
function open(logs: object[], modules = ['users']) {
  http.get.mockResolvedValue({
    props: {
      logs: { data: logs, meta: { current_page: 1, last_page: 1, total: logs.length, per_page: 30 } },
      filters: { actor: null, actor_name: null, account: null, account_name: null },
      counts: { team: 2 },
    },
  });
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <FeedbackProvider>
          <OdsProvider
            connection={{
              state: 'on',
              url: 'https://odsign.test',
              keyId: 'k',
              person: null,
              modules,
              message: null,
            }}
          >
            <ActivityPage />
          </OdsProvider>
        </FeedbackProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  auth.areas = ['PLATFORM', 'CLIENTS'];
});

describe('Atividades do ODSign', () => {
  it('a ação se lê sozinha e o alvo leva à página dele no console', async () => {
    open([
      log(1),
      log(2, { user: 'Sistema', email: null, action_label: 'atualizou a cobrança', target_label: null }),
      log(3, { action: 'deleted', action_label: 'excluiu', description: 'Carla Dias' }),
      log(4, { target_team: true, description: 'Davi Rocha' }),
    ]);
    await screen.findByText('Bruno Lima');
    const [, changed, system, deleted, team] = screen.getAllByRole('row');
    expect(within(changed).getByText('Alterou usuário')).toBeTruthy();
    expect(within(changed).getByRole('link', { name: 'Bruno Lima' }).getAttribute('href')).toBe(
      '/superadmin/odsign/accounts/users/7',
    );
    expect(within(system).getByText('Atualizou a cobrança')).toBeTruthy();
    expect(within(system).queryByRole('link')).toBeNull();
    // Sem página para abrir (excluído) ou sem o módulo dela (equipe): fica só o nome.
    expect(within(deleted).getByText('Carla Dias')).toBeTruthy();
    expect(within(deleted).queryByRole('link')).toBeNull();
    expect(within(team).queryByRole('link')).toBeNull();
  });

  it('sem a área Clientes neste painel, o alvo fica só com o nome, mesmo com os módulos no ODSign', async () => {
    auth.areas = ['PLATFORM'];
    open(
      [
        log(1),
        log(2, { target_type: 'Account', description: 'Silva Contabilidade' }),
        log(3, { target_team: true, description: 'Davi Rocha' }),
      ],
      ['accounts', 'users', 'team'],
    );
    expect(await screen.findByText('Bruno Lima')).toBeTruthy();
    for (const name of ['Silva Contabilidade', 'Davi Rocha']) expect(screen.getByText(name)).toBeTruthy();
    for (const row of screen.getAllByRole('row')) expect(within(row).queryByRole('link')).toBeNull();
  });

  it('o que mudou e os dados técnicos ficam no detalhe', async () => {
    open([log(1)]);
    const action = await screen.findByText('Alterou usuário');
    expect(screen.queryByText(/99999-0000/)).toBeNull();
    fireEvent.click(action);
    const dialog = within(await screen.findByRole('dialog', { name: 'Detalhes do evento' }));
    expect(dialog.getByText('11 99999-0000')).toBeTruthy();
    expect(dialog.getByRole('button', { name: 'Dados técnicos da solicitação' })).toBeTruthy();
  });
});
