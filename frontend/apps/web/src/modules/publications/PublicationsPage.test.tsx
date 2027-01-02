import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { FeedbackProvider } from '@orvya/ui';
import { api } from '@/lib/api';
import type { CaptainStatus, PublicationTriageItem } from '@/modules/captain/api';
import PublicationsPage from './PublicationsPage';
import type { Publication } from './types';

const auth = vi.hoisted(() => ({ access: true }));
vi.mock('@/lib/auth', async (original) => ({
  ...(await original<typeof import('@/lib/auth')>()),
  useMe: () => ({ plan: { limits: { publicationNames: 5 } } }),
  usePerms: () => ({
    can: (permission: string) => auth.access || permission !== 'publications.access',
    canCreateActivity: () => true,
    feature: () => true,
    readOnly: false,
  }),
}));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  auth.access = true;
});

const item: Publication = {
  id: 'p1',
  searchId: null,
  source: 'IMPORT',
  publishedAt: '2026-11-20T03:00:00.000Z',
  journal: 'DJE-SP',
  content: 'Intimação: manifeste-se a parte autora no prazo de 15 dias.',
  cnjNumber: null,
  cnjFormatted: null,
  status: 'RECEIVED',
  matterId: null,
  matter: null,
  matterSuggestion: null,
  treatedByName: null,
  treatedAt: null,
  activitiesCount: 0,
};

const captain: CaptainStatus = {
  available: true,
  ready: true,
  canUse: true,
  features: {
    editor: true,
    publications: true,
    matters: true,
    copilot: true,
    knowledge: true,
    research: true,
    triage: true,
    whatsapp: false,
    chatgpt: false,
  },
};

function renderList(
  items: Publication[],
  status?: CaptainStatus,
  triage: Record<string, PublicationTriageItem> = {},
) {
  vi.spyOn(api, 'get').mockImplementation((async (path: string) => {
    if (path === '/publications/counts')
      return { RECEIVED: items.length, ASSIGNED: 0, REJECTED: 0, searches: 1 };
    if (path === '/publications') return { items, nextCursor: null, total: items.length };
    if (path === '/captain/status' && status) return status;
    if (path.startsWith('/captain/publications/triage') && status) return { items: triage };
    throw new Error(`GET inesperado: ${path}`);
  }) as typeof api.get);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter(
    [
      { path: '/app/publications', element: <PublicationsPage /> },
      { path: '/app/publications/:id', element: <h1>Página da publicação</h1> },
    ],
    { initialEntries: ['/app/publications?q=intima%C3%A7%C3%A3o'] },
  );
  render(
    <QueryClientProvider client={client}>
      <FeedbackProvider>
        <RouterProvider router={router} />
      </FeedbackProvider>
    </QueryClientProvider>,
  );
  return router;
}
const rowOf = async (text: string) => (await screen.findByText(text)).closest('li')!;

it('clicar na publicação abre a página dela com a situação e a busca da lista (a aba Todas fica fora da URL); a seleção e o texto selecionado não abrem', async () => {
  const router = renderList([item]);
  const row = await rowOf(item.content);
  expect(within(row).getByRole('link', { name: 'Abrir publicação' }).getAttribute('href')).toBe(
    '/app/publications/p1?status=RECEIVED&q=intima%C3%A7%C3%A3o',
  );

  fireEvent.click(within(row).getByRole('checkbox', { name: /Selecionar publicação de 20\/11\/2026/ }));
  expect(await screen.findByText(/1 selecionad/)).toBeTruthy();
  // Quem só selecionou um trecho para copiar continua na lista.
  const selection = vi
    .spyOn(window, 'getSelection')
    .mockReturnValue({ toString: () => 'prazo de 15 dias' } as Selection);
  fireEvent.click(screen.getByText(item.content));
  selection.mockRestore();
  expect(router.state.location.pathname).toBe('/app/publications');

  fireEvent.click(screen.getByText(item.content));
  await waitFor(() => expect(router.state.location.pathname).toBe('/app/publications/p1'));
  expect(router.state.location.search).toBe('?status=RECEIVED&q=intima%C3%A7%C3%A3o');
  expect(router.state.location.state).toEqual({ fromList: true });
  expect(await screen.findByRole('heading', { name: 'Página da publicação' })).toBeTruthy();
});

it('quem perde ou ganha o acesso com a página aberta vê o aviso ou a lista, e não a tela de erro', async () => {
  const router = renderList([item]);
  await rowOf(item.content);
  auth.access = false;
  await act(() => router.navigate('/app/publications?q=laudo'));
  expect(screen.getByText('Você não tem acesso às publicações')).toBeTruthy();
  auth.access = true;
  await act(() => router.navigate('/app/publications'));
  expect(await rowOf(item.content)).toBeTruthy();
});

it('com a triagem automática parada pelos créditos, a lista avisa e diz o que fazer', async () => {
  const status = { ...captain, triagePaused: true };
  renderList([item], status);
  const warning = await screen.findByText(/A triagem automática parou/);
  expect(warning.textContent).toMatch(/Resumir e sugerir prazo/);
  cleanup();
  // Sem crédito nenhum, o botão da publicação também não responde: o aviso não manda usá-lo.
  renderList([item], { ...status, canUse: false });
  expect((await screen.findByText(/A triagem automática parou/)).textContent).not.toMatch(/Resumir/);
  cleanup();
  renderList([item], { ...status, triagePaused: false });
  await rowOf(item.content);
  await waitFor(() => expect(api.get).toHaveBeenCalledWith('/captain/status', undefined, expect.anything()));
  expect(screen.queryByText(/A triagem automática parou/)).toBeNull();
});

it('concluir pela lista, uma ou várias, pergunta antes, com os prazos sugeridos e o aviso de que não há volta', async () => {
  const other = { ...item, id: 'p2', content: 'Vista às partes sobre o laudo.' };
  const done = { ...item, id: 'p3', content: 'Juntada de documentos.', activitiesCount: 1 };
  renderList([item, other, done], captain, {
    p1: {
      urgency: 'ALTA',
      actLabel: 'Intimação',
      actDescription: 'Intimação para manifestação',
      summary: '',
      deadline: { title: 'Manifestação', dueDate: '2026-12-11' },
      automatic: true,
    },
  });
  const post = vi.spyOn(api, 'post').mockResolvedValue({} as never);
  const row = await rowOf(item.content);
  await within(row).findByText('11/12/2026');
  fireEvent.click(within(row).getByRole('button', { name: 'Concluir' }));
  const asked = await screen.findByRole('dialog', { name: 'Concluir sem criar atividades?' });
  expect(
    within(asked).getByText(
      'Ela tem prazo sugerido até 11/12/2026. Concluir agora não cria nenhuma atividade na agenda, e ela não poderá voltar para Recebidas.',
    ),
  ).toBeTruthy();
  fireEvent.click(within(asked).getByRole('button', { name: 'Voltar' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(post).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole('checkbox', { name: 'Selecionar todos desta página' }));
  const bar = await screen.findByRole('region', { name: 'Ações em lote' });
  fireEvent.click(within(bar).getByRole('button', { name: 'Concluir' }));
  const askedAll = await screen.findByRole('dialog', {
    name: 'Concluir 3 publicações sem criar atividades?',
  });
  expect(within(askedAll).getByText(/^1 delas tem prazo sugerido\. .*elas não poderão voltar/)).toBeTruthy();
  expect(post).not.toHaveBeenCalled();
  fireEvent.click(within(askedAll).getByRole('button', { name: 'Concluir sem atividades' }));
  await waitFor(() => expect(post).toHaveBeenCalledTimes(3));
});

it('buscar e vincular o processo avisa antes que ele passa a ser monitorado e ocupa uma vaga do plano', async () => {
  renderList([{ ...item, cnjNumber: '10001234520268260100', cnjFormatted: '1000123-45.2026.8.26.0100' }]);
  const answer = vi.mocked(api.get).getMockImplementation()!;
  vi.mocked(api.get).mockImplementation((async (path: string) =>
    path === '/lawsuit-monitors/b1'
      ? {
          id: 'b1',
          status: 'FOUND',
          matterId: null,
          result: [{ resultIndex: 0, cnjNumber: '10001234520268260100', importedMatterId: null }],
        }
      : answer(path)) as typeof api.get);
  const post = vi.spyOn(api, 'post').mockImplementation((async (path: string) => {
    if (path === '/lawsuit-monitors') return { items: [{ id: 'b1' }] };
    if (path === '/lawsuit-monitors/b1/import') return { id: 'm1', monitoring: false };
    return {};
  }) as typeof api.post);
  const find = async () =>
    fireEvent.click(await screen.findByRole('button', { name: 'Buscar e vincular processo' }));

  await find();
  const asked = await screen.findByRole('dialog', { name: 'Buscar e vincular o processo?' });
  expect(
    within(asked).getByText(/passa a ser monitorado, o que ocupa uma vaga de monitoramento do plano/),
  ).toBeTruthy();
  fireEvent.click(within(asked).getByRole('button', { name: 'Cancelar' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(post).not.toHaveBeenCalled();

  await find();
  fireEvent.click(
    within(await screen.findByRole('dialog')).getByRole('button', { name: 'Buscar e vincular' }),
  );
  // Sem vaga livre, o aviso do fim diz que o processo entrou sem monitoramento.
  expect(await screen.findByText('Ele entrou sem monitoramento. Confira as vagas do plano.')).toBeTruthy();
  expect(post.mock.calls.map(([path]) => path)).toEqual([
    '/lawsuit-monitors',
    '/lawsuit-monitors/b1/import',
    '/publications/p1/link',
  ]);
});

it('com atividade já criada, concluir pela lista segue direto, como na página da publicação', async () => {
  renderList([{ ...item, activitiesCount: 1 }]);
  const post = vi.spyOn(api, 'post').mockResolvedValue({} as never);
  fireEvent.click(within(await rowOf(item.content)).getByRole('button', { name: 'Concluir' }));
  await waitFor(() => expect(post).toHaveBeenCalledWith('/publications/p1/complete'));
  expect(screen.queryByRole('dialog')).toBeNull();
});
