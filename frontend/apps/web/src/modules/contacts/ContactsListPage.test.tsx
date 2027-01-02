import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { FeedbackProvider } from '@orvya/ui';
import { afterEach, expect, it, vi } from 'vitest';
import { api } from '@/lib/api';
import { tagFilterGroup } from '../tags/api';
import ContactsListPage from './ContactsListPage';

const permissions = vi.hoisted(() => ({ readOnly: false, can: () => false, canCreateActivity: () => false }));
const features = vi.hoisted(() => ({ contactOverview: false }));
vi.mock('@/lib/auth', () => ({ useMe: () => ({ features }), usePerms: () => permissions }));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  permissions.readOnly = false;
  features.contactOverview = false;
});

function setup(canEdit = true, url = '/app/contacts') {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });

  vi.spyOn(api, 'get').mockImplementation((async (path: string) => {
    if (path === '/contacts')
      return {
        items: [
          {
            id: 'contact',
            kind: 'PERSON',
            name: 'Maria',
            isClient: true,
            nickname: null,
            phones: [],
            emails: [],
            notificationsCount: 0,
            tags: [{ id: 'vip', name: 'VIP', color: 'amber' }],
            canEdit,
            canDelete: canEdit,
          },
        ],
        total: 1,
        totalAll: 1,
        nextCursor: null,
      };
    if (path === '/tags')
      return [
        { id: 'vip', name: 'VIP', color: 'amber', usage: { CONTACT: 1, MATTER: 0, CONSULTATION: 0 } },
        { id: 'ind', name: 'Indicação', color: 'green', usage: { CONTACT: 0, MATTER: 0, CONSULTATION: 0 } },
      ];
    if (path === '/saved-views')
      return [
        {
          id: 'sem-conversa',
          name: 'Sem conversa recente',
          visibility: 'PERSONAL',
          config: { params: { isClient: 'true' } },
          canEdit: true,
          canDelete: true,
        },
      ];
    if (path === '/contacts/contact/peek')
      return {
        matters: { total: 0, active: 0, items: [] },
        consultations: {
          total: 1,
          items: [
            {
              id: 'c1',
              subject: 'Revisão de contrato',
              waitingOn: 'CLIENT',
              waitingSince: '2026-12-10T12:00:00Z',
              lastNoteAt: null,
            },
          ],
        },
        charges: {
          total: 1,
          value: '150.00',
          overdue: { total: 1, value: '150.00' },
          items: [
            {
              id: 'e1',
              description: 'Honorários',
              value: '150.00',
              dueDate: '2026-12-01',
              overdue: true,
              chargeUrl: null,
            },
          ],
        },
      };
    throw new Error(`Requisição inesperada: ${path}`);
  }) as typeof api.get);
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[url]}>
        <FeedbackProvider>
          <ContactsListPage />
        </FeedbackProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { client };
}

it('oferece as ações em lote e preserva contatos que não puderam ser excluídos', async () => {
  const batch = vi.spyOn(api, 'post').mockResolvedValue({
    updated: [],
    failed: [{ id: 'contact', message: 'Contato vinculado a processo ativo.' }],
  });
  const { client } = setup();
  fireEvent.click(await screen.findByRole('checkbox', { name: 'Selecionar Maria' }));
  // Sem telefone nem e-mail, a célula mostra só o traço.
  expect(screen.queryByText('Nenhum telefone')).toBeNull();
  expect(screen.queryByText('Nenhum email')).toBeNull();
  expect(screen.getAllByText('—').length).toBeGreaterThanOrEqual(2);
  // As ações ficam em linha na barra do lote (formato do HubSpot), sem o menu "Ações".
  const bar = screen.getByRole('region', { name: 'Ações em lote' });
  expect(within(bar).queryByRole('button', { name: 'Ações' })).toBeNull();
  for (const name of ['Definir como clientes', 'Definir como contatos', 'Excluir selecionados'])
    expect(within(bar).getByRole('button', { name })).toBeTruthy();
  expect(within(bar).queryByRole('button', { name: 'Exportar selecionados (XLSX)' })).toBeNull();
  fireEvent.click(within(bar).getByRole('button', { name: 'Excluir selecionados' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Excluir' }));
  await waitFor(() =>
    expect(batch).toHaveBeenCalledWith('/contacts/batch', { ids: ['contact'], action: 'DELETE' }),
  );
  await screen.findByText(/Contato vinculado a processo ativo/);
  expect(screen.getByRole('checkbox', { name: 'Selecionar Maria' }).getAttribute('aria-checked')).toBe(
    'true',
  );
  client.clear();
});

/** Escolhe na lista do "Adicionar filtro" o filtro a aplicar. */
async function addFilter(name: string) {
  fireEvent.click(screen.getByRole('button', { name: 'Adicionar filtro' }));
  fireEvent.click(await screen.findByRole('menuitem', { name }));
}

it('mostra só os filtros aplicados, aplica cada um na hora e mostra o valor dos aplicados', async () => {
  const { client } = setup();
  await screen.findByRole('checkbox', { name: 'Selecionar Maria' });
  // Sem filtro aplicado, só o "Adicionar filtro".
  expect(screen.queryByRole('button', { name: /^Tipo:/ })).toBeNull();
  expect(screen.queryByRole('button', { name: /^Notificações:/ })).toBeNull();
  await addFilter('Tipo');
  fireEvent.click(await screen.findByRole('radio', { name: 'Cliente' }));
  await waitFor(() =>
    expect(api.get).toHaveBeenCalledWith(
      '/contacts',
      expect.objectContaining({ isClient: 'true' }),
      expect.anything(),
    ),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Tipo: Cliente' }));
  await addFilter('Notificações');
  fireEvent.click(await screen.findByRole('radio', { name: 'Com notificação' }));
  await waitFor(() =>
    expect(api.get).toHaveBeenCalledWith(
      '/contacts',
      expect.objectContaining({ isClient: 'true', notifications: 'WITH' }),
      expect.anything(),
    ),
  );
  expect(screen.getByText('Tipo: Cliente')).toBeTruthy();
  expect(screen.getByText('Notificações: Com notificação')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Remover Tipo: Cliente' }));
  await waitFor(() => expect(screen.queryByText('Tipo: Cliente')).toBeNull());
  expect(screen.getByText('Notificações: Com notificação')).toBeTruthy();
  client.clear();
});

it('mostra as etiquetas, filtra por elas e etiqueta os selecionados em lote', async () => {
  const post = vi.spyOn(api, 'post').mockResolvedValue({ updated: ['contact'], failed: [] });
  const { client } = setup();
  await screen.findByRole('checkbox', { name: 'Selecionar Maria' });
  expect(screen.getByText('VIP')).toBeTruthy();
  await addFilter('Etiquetas');
  fireEvent.click(await screen.findByRole('checkbox', { name: 'Indicação' }));
  await waitFor(() =>
    expect(api.get).toHaveBeenCalledWith(
      '/contacts',
      expect.objectContaining({ tagIds: 'ind' }),
      expect.anything(),
    ),
  );
  expect(screen.getByText('Etiquetas: Indicação')).toBeTruthy();

  fireEvent.click(await screen.findByRole('checkbox', { name: 'Selecionar Maria' }));
  const bar = screen.getByRole('region', { name: 'Ações em lote' });
  fireEvent.click(within(bar).getByRole('button', { name: 'Etiquetar' }));
  const dialog = await screen.findByRole('dialog', { name: 'Etiquetar 1 contato' });
  // A Maria já tem o VIP: a caixa vem marcada, e desmarcar tira a etiqueta.
  expect(within(dialog).getByRole('checkbox', { name: 'VIP' }).getAttribute('aria-checked')).toBe('true');
  fireEvent.click(within(dialog).getByRole('checkbox', { name: 'VIP' }));
  fireEvent.click(within(dialog).getByRole('button', { name: 'Salvar' }));
  await waitFor(() =>
    expect(post).toHaveBeenCalledWith('/tags/apply', {
      entity: 'CONTACT',
      ids: ['contact'],
      tagIds: ['vip'],
      mode: 'REMOVE',
    }),
  );
  client.clear();
});

it('a linha não tem mais a seta do resumo: o nome leva à ficha do contato, sem consultar o resumo', async () => {
  // O resumo expansível da linha saiu na 2.11.0 (listagens no formato do HubSpot).
  const { client } = setup();
  await screen.findByRole('checkbox', { name: 'Selecionar Maria' });
  expect(screen.queryByRole('button', { name: 'Resumo de Maria' })).toBeNull();
  expect(screen.getByRole('link', { name: 'Maria' }).getAttribute('href')).toBe('/app/contacts/contact/data');
  expect(api.get).not.toHaveBeenCalledWith('/contacts/contact/peek', undefined, expect.anything());
  client.clear();
});

it('a prévia abre numa gaveta com o que está em aberto e leva à ficha', async () => {
  const { client } = setup();
  await screen.findByRole('checkbox', { name: 'Selecionar Maria' });
  fireEvent.click(screen.getByRole('button', { name: 'Prévia de Maria' }));
  const drawer = await screen.findByRole('dialog', { name: 'Maria' });
  expect(await within(drawer).findByRole('link', { name: 'Revisão de contrato' })).toBeTruthy();
  expect(within(drawer).getByRole('link', { name: 'Abrir ficha' }).getAttribute('href')).toBe(
    '/app/contacts/contact',
  );
  client.clear();
});

it('ordena pela última interação só quando a API sabe ordenar', async () => {
  const before = setup();
  await screen.findByRole('checkbox', { name: 'Selecionar Maria' });
  expect(screen.queryByText('Última interação')).toBeNull();
  before.client.clear();
  cleanup();

  features.contactOverview = true;
  const { client } = setup();
  await screen.findByRole('checkbox', { name: 'Selecionar Maria' });
  fireEvent.click(screen.getByRole('button', { name: /Última interação/ }));
  await waitFor(() =>
    expect(api.get).toHaveBeenCalledWith(
      '/contacts',
      expect.objectContaining({ sort: 'lastInteractionAt:asc' }),
      expect.anything(),
    ),
  );
  client.clear();
});

it('o segmento do menu dá o título da lista e filtra por pessoa ou empresa', async () => {
  const { client } = setup(true, '/app/contacts?kind=COMPANY&isClient=true');
  expect(await screen.findByRole('heading', { level: 1, name: 'Empresas: clientes' })).toBeTruthy();
  expect(api.get).toHaveBeenCalledWith(
    '/contacts',
    expect.objectContaining({ kind: 'COMPANY', isClient: 'true' }),
    expect.anything(),
  );
  // O próprio segmento não pede para ser salvo.
  expect(screen.queryByRole('button', { name: 'Salvar segmento' })).toBeNull();
  client.clear();
});

it('salva os filtros como um segmento, sem a pesquisa nem a página', async () => {
  const post = vi.spyOn(api, 'post').mockResolvedValue({ id: 'novo', config: { params: {} } });
  const { client } = setup(true, '/app/contacts?kind=PERSON&notifications=WITH&q=ma&contacts.page=2');
  fireEvent.click(await screen.findByRole('button', { name: 'Salvar segmento' }));
  const dialog = await screen.findByRole('dialog', { name: 'Salvar segmento' });
  fireEvent.change(within(dialog).getByRole('textbox', { name: /Nome/ }), {
    target: { value: 'Pessoas avisadas' },
  });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Salvar' }));
  await waitFor(() =>
    expect(post).toHaveBeenCalledWith('/saved-views', {
      module: 'CONTACTS',
      name: 'Pessoas avisadas',
      config: { params: { kind: 'PERSON', notifications: 'WITH' } },
    }),
  );
  client.clear();
});

it('mexer nos filtros de um segmento salvo oferece salvar as alterações nele', async () => {
  const put = vi.spyOn(api, 'put').mockResolvedValue({});
  const { client } = setup(true, '/app/contacts?view=sem-conversa&isClient=true&notifications=WITHOUT');
  expect(await screen.findByRole('heading', { level: 1, name: 'Sem conversa recente' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Salvar alterações' }));
  await waitFor(() =>
    expect(put).toHaveBeenCalledWith('/saved-views/sem-conversa', {
      config: { params: { isClient: 'true', notifications: 'WITHOUT' } },
    }),
  );
  client.clear();
});

it('a etiqueta excluída e os contatos meus de um segmento antigo têm pílula e podem ser tirados', async () => {
  const { client } = setup(true, '/app/contacts?tagIds=antiga&mine=true');
  fireEvent.click(await screen.findByRole('button', { name: 'Remover Etiquetas: etiqueta removida' }));
  fireEvent.click(screen.getByRole('button', { name: 'Remover Cadastrados por: mim' }));
  await waitFor(() =>
    expect(api.get).toHaveBeenCalledWith(
      '/contacts',
      expect.objectContaining({ tagIds: undefined, mine: undefined }),
      expect.anything(),
    ),
  );
  // Era a única etiqueta do escritório: a pílula aparece do mesmo jeito.
  expect(tagFilterGroup([], 'antiga')?.options).toEqual([{ value: 'antiga', label: 'etiqueta removida' }]);
  client.clear();
});

it('a lupa abre a pesquisa no lugar do título e a seta volta à lista inteira', async () => {
  const { client } = setup();
  await screen.findByRole('checkbox', { name: 'Selecionar Maria' });
  expect(screen.queryByRole('searchbox', { name: 'Buscar contatos' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Buscar contatos' }));
  fireEvent.change(screen.getByRole('searchbox', { name: 'Buscar contatos' }), {
    target: { value: 'maria' },
  });
  await waitFor(() =>
    expect(api.get).toHaveBeenCalledWith(
      '/contacts',
      expect.objectContaining({ q: 'maria' }),
      expect.anything(),
    ),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Fechar a pesquisa' }));
  await waitFor(() => expect(screen.queryByRole('searchbox', { name: 'Buscar contatos' })).toBeNull());
  client.clear();
});
