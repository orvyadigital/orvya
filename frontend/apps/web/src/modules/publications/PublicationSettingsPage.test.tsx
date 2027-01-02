import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { FeedbackProvider } from '@orvya/ui';
import { api } from '@/lib/api';
import PublicationSettingsPage from './PublicationSettingsPage';
import { SearchFormModal } from './SearchFormModal';
import type { PublicationSearch } from './types';

const auth = vi.hoisted(() => ({ access: true }));
vi.mock('@/lib/auth', async (original) => ({
  ...(await original<typeof import('@/lib/auth')>()),
  usePerms: () => ({
    can: () => auth.access,
    feature: () => true,
    planFeature: () => true,
    readOnly: false,
  }),
}));

vi.mock('@/modules/admin/AdminLayout', () => ({
  AdminLayout: ({ children }: { children: ReactNode }) => children,
}));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  auth.access = true;
});

const search = (id: string, extra: Partial<PublicationSearch> = {}): PublicationSearch => ({
  id,
  kind: 'DIARIO',
  personKind: 'PF',
  name: `Nome ${id}`,
  homonymRisk: false,
  oabNumber: '123456',
  oabUf: 'SP',
  cpf: null,
  scope: 'ALL',
  states: [],
  recipientIds: ['u1'],
  isActive: true,
  activeFrom: '2026-10-01T00:00:00.000Z',
  createdAt: '2026-10-01T00:00:00.000Z',
  lastSyncAt: null,
  lastError: null,
  lastErrorAt: null,
  ...extra,
});
const members = [
  { userId: 'u1', name: 'Ana Ativa', email: 'ana@x.com', profile: 'OWNER', isAdmin: true, status: 'ACTIVE' },
  {
    userId: 'u2',
    name: 'Beto Inativo',
    email: 'beto@x.com',
    profile: 'COLLABORATOR',
    isAdmin: false,
    status: 'INACTIVE',
  },
];

function renderWith(element: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter([{ path: '/', element }], { initialEntries: ['/'] });
  render(
    <QueryClientProvider client={client}>
      <FeedbackProvider>
        <RouterProvider router={router} />
      </FeedbackProvider>
    </QueryClientProvider>,
  );
}

it('mostra a falha da última captura do DJEN no aviso e na situação da pesquisa', async () => {
  const items = [
    search('ok'),
    search('falha', {
      lastError: 'Não foi possível consultar o DJEN na última captura.',
      lastErrorAt: '2026-11-11T12:00:00.000Z',
    }),
    // Pesquisa inativa não entra no aviso, mesmo com a falha antiga guardada.
    search('inativa', { isActive: false, lastError: 'Falha antiga.' }),
  ];
  vi.spyOn(api, 'get').mockImplementation((async (path: string) =>
    path === '/publication-searches'
      ? { items, limit: 5, used: 2, provider: { name: 'DJEN', automatic: true } }
      : members) as typeof api.get);
  renderWith(<PublicationSettingsPage />);
  expect(await screen.findByText('A última captura de publicações falhou para 1 nome')).toBeTruthy();
  expect(screen.getAllByText('Falha na captura')).toHaveLength(1);
  expect(screen.getAllByText('Ativa')).toHaveLength(1);
  expect(screen.getByText('Inativa')).toBeTruthy();
});

it('com o escritório suspenso, a pesquisa aparece pausada, e não ativa nem com falha', async () => {
  const items = [
    search('ok'),
    search('falha', { lastError: 'Falha antiga.' }),
    search('inativa', { isActive: false }),
  ];
  vi.spyOn(api, 'get').mockImplementation((async (path: string) =>
    path === '/publication-searches'
      ? { items, limit: 5, used: 2, provider: { name: 'DJEN', automatic: true }, paused: true }
      : members) as typeof api.get);
  renderWith(<PublicationSettingsPage />);
  expect(await screen.findByText('A captura de publicações está pausada')).toBeTruthy();
  expect(screen.getAllByText('Pausada')).toHaveLength(2);
  expect(screen.getByText('Inativa')).toBeTruthy();
  expect(screen.queryByText('Ativa')).toBeNull();
  expect(screen.queryByText(/falhou|Falha na captura/)).toBeNull();
});

it('falha ao carregar os nomes mostra o erro, e não que nenhum nome foi cadastrado', async () => {
  let fail = true;
  vi.spyOn(api, 'get').mockImplementation((async (path: string) => {
    if (path !== '/publication-searches') return members;
    if (fail) throw new Error('fora do ar');
    return { items: [search('ok')], limit: 5, used: 1, provider: { name: 'DJEN', automatic: true } };
  }) as typeof api.get);
  renderWith(<PublicationSettingsPage />);
  const retry = await screen.findByRole('button', { name: 'Tentar novamente' });
  expect(screen.queryByText(/Você ainda não cadastrou nomes/)).toBeNull();
  expect(screen.queryByRole('button', { name: 'Cadastrar nome' })).toBeNull();
  fail = false;
  fireEvent.click(retry);
  expect(await screen.findByText('Nome ok')).toBeTruthy();
});

it('sem permissão para as publicações, a página diz isso e não consulta os nomes', async () => {
  auth.access = false;
  const get = vi.spyOn(api, 'get').mockImplementation((async () => members) as typeof api.get);
  renderWith(<PublicationSettingsPage />);
  expect(await screen.findByText('Você não tem acesso às publicações')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Cadastrar nome' })).toBeNull();
  expect(get).not.toHaveBeenCalledWith('/publication-searches', undefined, expect.anything());
});

it('ao salvar, tira dos destinatários quem não está mais ativo no escritório', async () => {
  vi.spyOn(api, 'get').mockImplementation((async () => members) as typeof api.get);
  const put = vi.spyOn(api, 'put').mockImplementation((async () => ({})) as typeof api.put);
  const saved = vi.fn();
  renderWith(
    <SearchFormModal
      initial={search('s1', { recipientIds: ['u1', 'u2', 'removido'] })}
      onClose={() => {}}
      onSaved={saved}
    />,
  );
  await screen.findByText('Ana Ativa');
  fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
  await waitFor(() => expect(put).toHaveBeenCalledTimes(1));
  const [path, body] = put.mock.calls[0] as [string, { recipientIds: string[] }];
  expect(path).toBe('/publication-searches/s1');
  expect(body.recipientIds).toEqual(['u1']);
  await waitFor(() => expect(saved).toHaveBeenCalled());
});

it('o CPF pela metade não impede salvar a pesquisa de pessoa jurídica', async () => {
  vi.spyOn(api, 'get').mockImplementation((async () => members) as typeof api.get);
  const put = vi.spyOn(api, 'put').mockImplementation((async () => ({})) as typeof api.put);
  renderWith(<SearchFormModal initial={search('s1')} onClose={() => {}} onSaved={() => {}} />);
  await screen.findByText('Ana Ativa');
  fireEvent.change(screen.getByLabelText('CPF'), { target: { value: '123' } });
  fireEvent.click(screen.getByRole('button', { name: 'Pessoa jurídica' }));
  fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
  await waitFor(() =>
    expect(put).toHaveBeenCalledWith(
      '/publication-searches/s1',
      expect.objectContaining({ personKind: 'PJ', cpf: null }),
    ),
  );
});

it('mostra a pesquisa que não avisa ninguém', async () => {
  vi.spyOn(api, 'get').mockImplementation((async (path: string) =>
    path === '/publication-searches'
      ? {
          items: [search('ok'), search('vazia', { recipientIds: [] })],
          limit: 5,
          used: 2,
          provider: { name: 'DJEN', automatic: true },
        }
      : members) as typeof api.get);
  renderWith(<PublicationSettingsPage />);
  expect(await screen.findAllByText('Ninguém recebe os avisos')).toHaveLength(1);
});

it('mostra a pesquisa que só avisa quem está desativado, com o nome dele', async () => {
  vi.spyOn(api, 'get').mockImplementation((async (path: string) =>
    path === '/publication-searches'
      ? {
          items: [
            search('desativado', { recipientIds: ['u2'] }),
            search('misto', { recipientIds: ['u1', 'u2'] }),
          ],
          limit: 5,
          used: 2,
          provider: { name: 'DJEN', automatic: true },
        }
      : members) as typeof api.get);
  renderWith(<PublicationSettingsPage />);
  expect(await screen.findByText('Ana Ativa, Beto Inativo')).toBeTruthy();
  const badge = screen.getByText('Ninguém recebe os avisos');
  expect(badge.closest('tr')?.textContent).toContain('Nome desativado');
  expect(badge.closest('tr')?.textContent).toContain('Beto Inativo');
});

it('sem a lista de membros, não acusa a pesquisa que tem destinatário', async () => {
  vi.spyOn(api, 'get').mockImplementation((async (path: string) => {
    if (path !== '/publication-searches') throw new Error('fora do ar');
    return { items: [search('ok')], limit: 5, used: 1, provider: { name: 'DJEN', automatic: true } };
  }) as typeof api.get);
  renderWith(<PublicationSettingsPage />);
  expect(await screen.findByText('Nome ok')).toBeTruthy();
  await waitFor(() => expect(api.get).toHaveBeenCalledTimes(2));
  expect(screen.queryByText('Ninguém recebe os avisos')).toBeNull();
});
