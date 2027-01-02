import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { FeedbackProvider } from '@orvya/ui';
import { afterEach, expect, it, vi } from 'vitest';
import { api } from '@/lib/api';
import { PortalShell } from '@/layouts/PortalShell';
import PortalMatterPage from './PortalMatterPage';
import PortalMattersPage from './PortalMattersPage';

const session = vi.hoisted(() => ({ me: {} as Record<string, unknown> }));
vi.mock('@/lib/auth', async (original) => ({
  ...(await original<typeof import('@/lib/auth')>()),
  useMe: () => ({
    sessionKind: 'PORTAL',
    user: { id: 'u1', name: 'Cliente Portal', platformRole: 'NONE' },
    tenant: null,
    memberships: [],
    features: {},
    ...session.me,
  }),
  useSignOut: () => vi.fn(),
}));
const clients: QueryClient[] = [];
afterEach(() => {
  session.me = {};
  cleanup();
  clients.splice(0).forEach((client) => client.clear());
  vi.restoreAllMocks();
});

function portal({ news = [] as unknown[], version = '1.1.4', documents = [] as unknown[] } = {}) {
  vi.spyOn(api, 'get').mockImplementation(
    async (path) =>
      (
        ({
          '/portal/me': { office: { name: 'Silva Advogados' }, contact: { name: 'Cliente' } },
          '/portal/news': news,
          '/portal/matters': [],
          '/portal/documents': documents,
          '/version': { version },
        }) as Record<string, unknown>
      )[path] as never,
  );
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  clients.push(client);
  render(
    <QueryClientProvider client={client}>
      <FeedbackProvider>
        <MemoryRouter initialEntries={['/portal']}>
          <Routes>
            <Route path="/portal" element={<PortalShell />}>
              <Route index element={<PortalMattersPage />} />
            </Route>
            <Route path="/app/workspace" element={<p>Aplicativo do escritório</p>} />
          </Routes>
        </MemoryRouter>
      </FeedbackProvider>
    </QueryClientProvider>,
  );
}

it('Novidades só entra no menu do portal quando há comunicado publicado', async () => {
  portal();
  const nav = await screen.findByRole('navigation', { name: 'Portal do cliente' });
  await waitFor(() =>
    expect(api.get).toHaveBeenCalledWith('/portal/news', undefined, { signal: expect.any(AbortSignal) }),
  );
  expect(within(nav).queryByRole('link', { name: 'Novidades' })).toBeNull();
  expect(within(nav).getByRole('link', { name: 'Meu perfil' })).toBeTruthy();
  cleanup();
  portal({
    news: [
      {
        id: 'n1',
        title: 'Recesso de fim de ano',
        body: 'O escritório fecha de 24/12 a 02/01.',
        date: '2026-12-01',
      },
    ],
  });
  expect(
    await within(await screen.findByRole('navigation', { name: 'Portal do cliente' })).findByRole('link', {
      name: 'Novidades',
    }),
  ).toBeTruthy();
});

/** Cliente de um escritório que também trabalha em outro. */
const BOTH = {
  tenant: { id: 't-silva', name: 'Silva Advogados' },
  accesses: [
    { tenantId: 't-lima', tenantName: 'Lima Advocacia', portal: false },
    { tenantId: 't-silva', tenantName: 'Silva Advogados', portal: true },
  ],
};

it('quem também trabalha num escritório volta a ele pelo menu da conta', async () => {
  session.me = BOTH;
  const change = vi.spyOn(api, 'switchSession').mockResolvedValue(undefined);
  portal();
  fireEvent.keyDown(await screen.findByRole('button', { name: 'Cliente Portal' }), { key: 'Enter' });
  const open = await screen.findByRole('menuitem', { name: 'Portal do Cliente · Silva Advogados' });
  expect(open.getAttribute('aria-disabled')).toBe('true');
  fireEvent.click(screen.getByRole('menuitem', { name: 'Lima Advocacia' }));
  expect(await screen.findByText('Aplicativo do escritório')).toBeTruthy();
  expect(change).toHaveBeenCalledWith('/auth/switch-tenant', { tenantId: 't-lima' });
});

it('com o portal fora do plano, oferece o escritório além do "Sair"', async () => {
  session.me = { ...BOTH, features: { customerPortal: false } };
  const change = vi.spyOn(api, 'switchSession').mockResolvedValue(undefined);
  portal();
  await screen.findByText('Portal indisponível');
  expect(screen.getByRole('button', { name: 'Sair' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Lima Advocacia' }));
  expect(await screen.findByText('Aplicativo do escritório')).toBeTruthy();
  expect(change).toHaveBeenCalledWith('/auth/switch-tenant', { tenantId: 't-lima' });
});

it('sem outro acesso, o menu da conta não oferece troca', async () => {
  session.me = { tenant: BOTH.tenant, accesses: BOTH.accesses.slice(1) };
  portal();
  fireEvent.keyDown(await screen.findByRole('button', { name: 'Cliente Portal' }), { key: 'Enter' });
  expect((await screen.findAllByRole('menuitem')).map((item) => item.textContent)).toEqual([
    'Meu perfil',
    'Sair',
  ]);
});

it('mostra os documentos compartilhados fora dos processos, com a API que traz a lista', async () => {
  portal({
    documents: [
      {
        id: 'd1',
        kind: 'FILE',
        description: 'Contrato de honorários assinado',
        createdAt: '2026-11-10T12:00:00.000Z',
      },
    ],
  });
  const link = await screen.findByRole('link', { name: 'Contrato de honorários assinado' });
  expect(link.getAttribute('href')).toBe('/api/v1/portal/documents/d1/download');
  expect(screen.getByText('Outros documentos')).toBeTruthy();
});

it('andamento sem hora mostra só o dia', async () => {
  vi.spyOn(api, 'get').mockResolvedValue({
    id: 'm1',
    recordNumber: '000001',
    title: 'Cliente x Banco',
    type: 'LAWSUIT',
    status: 'ACTIVE',
    movements: [
      { id: 'mv1', occurredAt: '2026-12-10T03:00:00.000Z', contentHtml: '<p>Sentença</p>' },
      { id: 'mv2', occurredAt: '2026-12-09T17:30:00.000Z', contentHtml: '<p>Conclusão</p>' },
      { id: 'mv3', occurredAt: '2018-01-10T02:00:00.000Z', contentHtml: '<p>Distribuição</p>' },
    ],
    hearings: [],
    documents: [],
  } as never);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  clients.push(client);
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/portal/matters/m1']}>
        <PortalMatterPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  expect(await screen.findByText('10/12/2026')).toBeTruthy();
  expect(screen.getByText('09/12/2026, 14:30')).toBeTruthy();
  expect(screen.getByText('10/01/2018')).toBeTruthy();
});

it('com a API anterior, não pede a lista e não mostra o cartão', async () => {
  portal({
    version: '1.1.3',
    documents: [{ id: 'd1', kind: 'FILE', description: 'Contrato', createdAt: '2026-11-10T12:00:00.000Z' }],
  });
  await screen.findByText('Nenhum processo disponível');
  await waitFor(() =>
    expect(api.get).toHaveBeenCalledWith('/version', undefined, { signal: expect.any(AbortSignal) }),
  );
  expect(api.get).not.toHaveBeenCalledWith('/portal/documents', undefined, expect.anything());
  expect(screen.queryByText('Outros documentos')).toBeNull();
});
