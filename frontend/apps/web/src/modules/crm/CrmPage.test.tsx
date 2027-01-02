import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { FeedbackProvider } from '@orvya/ui';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/lib/api';
import type { Activity } from '@/modules/activities/api';
import { moveCard, type Board, type Stage } from './api';
import CrmPage from './CrmPage';
import { CRM_PAGES, type CrmTypePage } from './pages';

const quickAdd = vi.hoisted(() => vi.fn());
vi.mock('@/lib/auth', () => ({
  ME_KEY: ['me'],
  useMe: () => ({ user: { id: 'owner' }, preferences: null }),
  usePerms: () => ({
    can: () => true,
    canCreateActivity: () => true,
    feature: () => true,
    readOnly: false,
    member: { userId: 'owner', profile: 'COORDINATOR', isAdmin: true, teamIds: [] },
  }),
}));
vi.mock('@/app/quickAdd', () => ({ useQuickAdd: () => quickAdd }));

const clients: QueryClient[] = [];
afterEach(() => {
  cleanup();
  clients.splice(0).forEach((client) => client.clear());
  quickAdd.mockReset();
  vi.restoreAllMocks();
});

const stage = (id: string, name: string, extra: Partial<Stage> = {}): Stage => ({
  id,
  name,
  color: 'blue',
  status: 'OPEN',
  isDefault: false,
  ...extra,
});
const TODO = stage('todo', 'A concluir', { isDefault: true });
const DOING = stage('doing', 'Em andamento');
const DONE = stage('done', 'Concluída', { status: 'DONE', isDefault: true });
const task = {
  id: 'task-1',
  title: 'Redigir petição',
  type: 'TASK',
  status: 'OPEN',
  priority: 0,
  dueDate: '2026-12-20',
  startAt: null,
  endAt: null,
  allDay: false,
  overdue: true,
  participantIds: [],
  responsibleId: 'owner',
  responsibleTeamId: null,
  responsibleTeam: null,
  createdById: 'owner',
  matter: null,
  consultation: null,
  permissions: { canEdit: true, canDelete: true, canComplete: true },
} as unknown as Activity;
const board = (canManage = true): Board => ({
  columns: [
    { stage: TODO, items: [task], nextCursor: null, total: 1 },
    { stage: DOING, items: [], nextCursor: null, total: 0 },
    { stage: DONE, items: [], nextCursor: null, total: 0 },
  ],
  total: 1,
  canManage,
});

function open(query = '', data = board(), page?: CrmTypePage) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  clients.push(client);
  vi.spyOn(api, 'get').mockImplementation((async (path: string) =>
    path === '/crm/board' ? data : []) as typeof api.get);
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[`/app/crm${query}`]}>
        <FeedbackProvider>
          <CrmPage page={page} />
        </FeedbackProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('quadro do CRM', () => {
  it('mostra uma coluna por status, com a contagem e os cartões', async () => {
    open();
    const column = await screen.findByRole('region', { name: 'A concluir' });
    expect(within(column).getByRole('button', { name: 'Redigir petição' })).toBeTruthy();
    expect(within(column).getByText('1 atividade')).toBeTruthy();
    expect(
      within(screen.getByRole('region', { name: 'Em andamento' })).getByText('Nenhuma atividade.'),
    ).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Concluída' })).toBeTruthy();
  });

  it('esconde a barra do navegador no quadro e não mostra a contagem geral', async () => {
    open('', { ...board(), total: 3245 });
    const region = await screen.findByRole('region', { name: 'Quadro de atividades' });
    expect(region.classList.contains('[scrollbar-width:none]')).toBe(true);
    expect(screen.getByText('3.245 atividades').classList.contains('sr-only')).toBe(true);
  });

  it('envia ao servidor o vencimento e os filtros do endereço', async () => {
    open('?due=TODAY&people=owner&sort=priority:desc');
    await screen.findByRole('region', { name: 'A concluir' });
    expect(api.get).toHaveBeenCalledWith(
      '/crm/board',
      expect.objectContaining({ due: 'TODAY', people: 'owner', roles: 'RESPONSIBLE', sort: 'priority:desc' }),
      { signal: expect.any(AbortSignal) },
    );
  });

  it('na página de um tipo, só ele é pedido, contado e adicionado', async () => {
    const hearings = CRM_PAGES.find(({ type }) => type === 'HEARING')!;
    // O tipo do endereço não vale aqui.
    open('?types=TASK', { ...board(), total: 1 }, hearings);
    await screen.findByRole('region', { name: 'Quadro de audiências' });
    expect(screen.getByRole('heading', { level: 1, name: 'Audiências' })).toBeTruthy();
    expect(api.get).toHaveBeenCalledWith('/crm/board', expect.objectContaining({ types: 'HEARING' }), {
      signal: expect.any(AbortSignal),
    });
    expect(screen.getAllByText('1 audiência').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Nenhuma audiência.').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar audiência' }));
    expect(quickAdd).toHaveBeenLastCalledWith('HEARING');
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar audiência em Em andamento' }));
    expect(quickAdd).toHaveBeenLastCalledWith('HEARING', { stageId: 'doing' });
  });

  it('move pelo menu do cartão, sem arrastar', async () => {
    const post = vi.spyOn(api, 'post').mockResolvedValue({});
    open();
    fireEvent.click(await screen.findByRole('button', { name: 'Ações de Redigir petição' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Mover para Em andamento' }));
    await waitFor(() =>
      expect(post).toHaveBeenCalledWith('/crm/activities/task-1/move', { stageId: 'doing' }),
    );
  });

  it('move outro cartão enquanto o primeiro ainda é salvo', async () => {
    const post = vi.spyOn(api, 'post').mockReturnValue(new Promise(() => {}));
    const data = board();
    data.columns[0].items.push({ ...task, id: 'task-2', title: 'Ligar para o cliente' });
    open('', data);
    for (const title of ['Redigir petição', 'Ligar para o cliente']) {
      fireEvent.click(await screen.findByRole('button', { name: `Ações de ${title}` }));
      fireEvent.click(await screen.findByRole('menuitem', { name: 'Mover para Em andamento' }));
    }
    await waitFor(() => expect(post).toHaveBeenCalledTimes(2));
    expect(post).toHaveBeenLastCalledWith('/crm/activities/task-2/move', { stageId: 'doing' });
  });

  it('adiciona a atividade já no status da coluna, só nas em aberto', async () => {
    open();
    fireEvent.click(await screen.findByRole('button', { name: 'Adicionar atividade em Em andamento' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Tarefa' }));
    expect(quickAdd).toHaveBeenCalledWith('TASK', { stageId: 'doing' });
    expect(screen.queryByRole('button', { name: 'Adicionar atividade em Concluída' })).toBeNull();
  });

  it('cria um status', async () => {
    const post = vi.spyOn(api, 'post').mockResolvedValue(stage('new', 'Em revisão'));
    open();
    fireEvent.click(await screen.findByRole('button', { name: 'Adicionar status' }));
    fireEvent.change(await screen.findByLabelText(/^Nome/), { target: { value: 'Em revisão' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    await waitFor(() =>
      expect(post).toHaveBeenCalledWith('/crm/stages', { name: 'Em revisão', color: 'blue', status: 'OPEN' }),
    );
  });

  it('não oferece mudar os status a quem não gerencia', async () => {
    open('', board(false));
    await screen.findByRole('region', { name: 'A concluir' });
    expect(screen.queryByRole('button', { name: 'Adicionar status' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Ações do status A concluir' })).toBeNull();
  });
});

describe('moveCard', () => {
  it('leva o cartão e as contagens para a outra coluna', () => {
    const next = moveCard(board(), 'task-1', DONE);
    expect(next.columns.map(({ total }) => total)).toEqual([0, 0, 1]);
    expect(next.columns[2].items[0]).toMatchObject({ id: 'task-1', status: 'DONE', overdue: false });
  });

  it('não muda nada quando o cartão já está na coluna ou não existe', () => {
    const current = board();
    expect(moveCard(current, 'task-1', TODO)).toBe(current);
    expect(moveCard(current, 'outra', DONE)).toBe(current);
  });
});
