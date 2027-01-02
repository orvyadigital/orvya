import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FeedbackProvider } from '@orvya/ui';
import { api } from '@/lib/api';
import type { PlatformArea } from '@orvya/shared';
import type { AuditItem } from '../../components/shared';
import ActivityPage from './ActivityPage';

const auth = vi.hoisted(() => ({ areas: [] as PlatformArea[] }));
vi.mock('@/lib/auth', () => ({
  useMe: () => ({
    user: {
      id: 'admin',
      email: 'admin@example.test',
      platformRole: 'SUPER_ADMIN',
      platformAreas: auth.areas,
      isPrimarySuperAdmin: false,
    },
    memberships: [],
  }),
}));
const clients: QueryClient[] = [];
beforeEach(() => {
  auth.areas = ['CLIENTS', 'PLATFORM'];
});
afterEach(() => {
  cleanup();
  clients.splice(0).forEach((client) => client.clear());
  vi.restoreAllMocks();
});

function renderPage(url = '/superadmin/activity', rows: Partial<AuditItem>[] = []) {
  const get = vi
    .spyOn(api, 'get')
    .mockImplementation(async () => ({ data: rows, page: 1, pageSize: 30, total: rows.length }) as never);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  clients.push(client);
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[url]}>
        <FeedbackProvider>
          <ActivityPage />
        </FeedbackProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  /** Filtros da última consulta à lista. */
  const lastQuery = () => get.mock.calls.filter(([path]) => path === '/superadmin/audit-logs').at(-1)?.[1];
  const lastAction = () => ({ action: lastQuery()?.action, actionExcept: lastQuery()?.actionExcept });
  return { lastAction, lastQuery };
}

describe('Atividades por área', () => {
  it('separa as faturas da cobrança automática', async () => {
    const { lastAction } = renderPage();
    await waitFor(() => expect(lastAction()).toEqual({ action: undefined, actionExcept: undefined }));
    fireEvent.click(screen.getByRole('button', { name: 'Cobranças' }));
    await waitFor(() =>
      expect(lastAction()).toEqual({ action: 'billing.invoice.', actionExcept: undefined }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Cobrança automática e notificações' }));
    await waitFor(() =>
      expect(lastAction()).toEqual({ action: 'billing.', actionExcept: 'billing.invoice.' }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Escritórios' }));
    await waitFor(() => expect(lastAction()).toEqual({ action: 'tenant.', actionExcept: undefined }));
  });

  it('escritório e "Só do painel" não ficam juntos: escolher um tira o outro', async () => {
    const { lastQuery } = renderPage('/superadmin/activity?tenantId=t1&tenantLabel=Silva');
    await waitFor(() => expect(lastQuery()?.tenantId).toBe('t1'));
    fireEvent.click(screen.getByRole('button', { name: 'Origem' }));
    fireEvent.click(await screen.findByRole('radio', { name: 'Só do painel, sem escritório' }));
    await waitFor(() => expect(lastQuery()?.platformOnly).toBe('1'));
    expect(lastQuery()?.tenantId).toBeUndefined();
    vi.mocked(api.get).mockImplementation(async (path) => {
      const data = path === '/superadmin/options/tenants' ? [{ id: 't1', name: 'Silva', slug: 'silva' }] : [];
      return { data, page: 1, pageSize: 30, total: data.length } as never;
    });
    fireEvent.click(screen.getByRole('button', { name: 'Escritório' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Mostrar opções' }));
    fireEvent.change(screen.getByRole('combobox', { name: 'Escritório' }), { target: { value: 'Silva' } });
    fireEvent.click(await screen.findByRole('option', { name: 'Silva' }));
    await waitFor(() => expect(lastQuery()?.tenantId).toBe('t1'));
    expect(lastQuery()?.platformOnly).toBeUndefined();
  });

  it('depois das 21h, "Hoje" ainda é o dia de Brasília', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-31T01:30:00Z') });
    try {
      renderPage('/superadmin/activity?period=today');
      await waitFor(() =>
        expect(api.get).toHaveBeenCalledWith(
          '/superadmin/audit-logs',
          expect.objectContaining({ from: '2026-12-30', to: '2026-12-30' }),
          expect.anything(),
        ),
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it('exporta o CSV com o mesmo recorte da área aberta pelo endereço', async () => {
    const download = vi.spyOn(api, 'download').mockResolvedValue(undefined as never);
    renderPage('/superadmin/activity?action=billing.');
    fireEvent.click(await screen.findByRole('button', { name: 'Exportar CSV' }));
    await waitFor(() =>
      expect(download).toHaveBeenCalledWith(
        '/superadmin/audit-logs/export.csv',
        expect.objectContaining({ action: 'billing.', actionExcept: 'billing.invoice.' }),
        'orvya-atividades.csv',
      ),
    );
  });

  it('diz quem, o quê e em qual escritório, com o nome dele no lugar do código do item', async () => {
    const row: Partial<AuditItem> = {
      id: 'a1',
      action: 'tenant.update',
      summary: 'Alterou o escritório',
      createdAt: '2026-12-31T10:00:00Z',
      entity: 'Tenant',
      entityId: 'cmx123',
      actor: { id: 'u1', name: 'Ana Souza', email: 'ana@example.test' },
      tenant: { id: 't1', name: 'Silva Advogados' },
    } as Partial<AuditItem>;
    renderPage('/superadmin/activity', [
      row,
      { ...row, id: 'a2', actor: null, tenant: null } as Partial<AuditItem>,
    ]);
    await screen.findByText('Sistema');
    const [, first, second] = screen.getAllByRole('row');
    expect(screen.getAllByRole('columnheader').map((th) => th.textContent)).toEqual([
      'Quando',
      'Quem',
      'Ação',
      'Escritório',
      'IP',
    ]);
    expect(within(first).getByText('Alterou o escritório')).toBeTruthy();
    expect(within(first).getByRole('link', { name: 'Silva Advogados' }).getAttribute('href')).toBe(
      '/superadmin/accounts/offices/t1',
    );
    expect(within(second).getByText('Sistema')).toBeTruthy();
    expect(screen.queryByText(/cmx123/)).toBeNull();
    // Sem a área Clientes, a ficha do escritório não abre: fica só o nome.
    cleanup();
    auth.areas = ['PLATFORM'];
    renderPage('/superadmin/activity', [row]);
    expect(await screen.findByText('Silva Advogados')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Silva Advogados' })).toBeNull();
  });
});
