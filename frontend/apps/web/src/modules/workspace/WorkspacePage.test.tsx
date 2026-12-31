import type { ReactNode } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { FeedbackProvider } from '@orvya/ui';
import { afterEach, expect, it, vi } from 'vitest';
import { api } from '@/lib/api';
import WorkspacePage from './WorkspacePage';

vi.mock('@/lib/auth', () => ({
  ME_KEY: ['me'],
  // Quem já tinha escolhido o calendário de conteúdo, que saiu do Início.
  useMe: () => ({
    user: { id: 'owner', name: 'Ana Lima' },
    tenant: { id: 'office' },
    preferences: { widgetsConfig: { home_pref_activities_display_content: true } },
  }),
  usePerms: () => ({ can: () => false, canCreateActivity: () => true, readOnly: false, member: null }),
}));
vi.mock('@/app/quickAdd', () => ({ useQuickAdd: () => vi.fn() }));
vi.mock('@/modules/activities/ActivityList', () => ({ ActivityList: () => <p>Atividades do dia</p> }));
vi.mock('./TeamQueues', () => ({ QueuePanel: () => null, QueueShortcuts: () => null }));
vi.mock('./WorkspaceOverview', () => ({
  WorkspaceOverview: ({
    activities,
    greetingInActivities,
  }: {
    activities: ReactNode;
    greetingInActivities?: boolean;
  }) => <div data-greeting-inside={!!greetingInActivities}>{activities}</div>,
}));

const clients: QueryClient[] = [];
afterEach(() => {
  cleanup();
  clients.splice(0).forEach((client) => client.clear());
  localStorage.clear();
  sessionStorage.clear();
  vi.restoreAllMocks();
});

function open(query = '', total = 1, statuses = ['OPEN']) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  clients.push(client);
  vi.spyOn(api, 'put').mockResolvedValue({} as never);
  vi.spyOn(api, 'get').mockImplementation((async (path: string) =>
    path === '/activities/trash'
      ? { items: [] }
      : path === '/activities'
        ? {
            items: total
              ? statuses.map((status, i) => ({ id: `a${i}`, title: 'Prazo', type: 'DEADLINE', status }))
              : [],
            total,
          }
        : []) as typeof api.get);
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[`/app/workspace?${query}`]}>
        <FeedbackProvider>
          <WorkspacePage />
        </FeedbackProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
const SEE = { name: 'Ver atividades de hoje' };
const see = () => fireEvent.click(screen.getByRole('button', SEE));

it('abre com a saudação e o convite; o botão mostra a lista, que fica aberta no resto do dia', async () => {
  open();
  expect(screen.getByRole('heading', { level: 1, name: /^(Bom dia|Boa tarde|Boa noite), Ana$/ })).toBeTruthy();
  expect(screen.getByRole('heading', { level: 2, name: 'O que temos para hoje?' })).toBeTruthy();
  expect(document.querySelector('[data-greeting-inside="true"]')).toBeTruthy();
  expect(screen.queryByText('Atividades do dia')).toBeNull();
  expect(api.get).not.toHaveBeenCalledWith('/activities', expect.anything(), expect.anything());
  see();
  expect(await screen.findByText('Atividades do dia')).toBeTruthy();
  expect(screen.queryByRole('button', SEE)).toBeNull();
  expect(document.querySelector('[data-greeting-inside="false"]')).toBeTruthy();
  await waitFor(() => expect(document.activeElement?.id).toBe('workspace-activities'));
  // De volta ao Início no mesmo dia, a lista aparece direto.
  cleanup();
  open();
  expect(await screen.findByText('Atividades do dia')).toBeTruthy();
  // No dia seguinte, a abertura volta.
  cleanup();
  sessionStorage.setItem('orvya.workspace.day:owner', '2026-01-01');
  open();
  expect(screen.getByRole('button', SEE)).toBeTruthy();
});

it('a lista de tarefas aberta pelo endereço não passa pela abertura', async () => {
  open('list=l1');
  expect(await screen.findByText('Atividades do dia')).toBeTruthy();
  expect(screen.queryByRole('button', SEE)).toBeNull();
});

it('mostra as atividades de hoje e as atrasadas sem filtros nem botão de adicionar', async () => {
  const filters = { people: ['owner'], roles: ['RESPONSIBLE'], types: ['DEADLINE'], status: 'DONE' };
  open(new URLSearchParams({ filters: JSON.stringify(filters), status: 'OVERDUE' }).toString());
  see();
  expect(await screen.findByText('Atividades do dia')).toBeTruthy();
  // Um endereço antigo com filtros não esconde nada: não haveria como limpá-los.
  const day = vi
    .mocked(api.get)
    .mock.calls.map(([, query]) => query)
    .find((query) => query?.includeOverdue);
  expect(day).toBeTruthy();
  for (const key of ['people', 'roles', 'types', 'status']) expect(day).not.toHaveProperty(key);
  expect(screen.queryByRole('button', { name: /^Filtr/ })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Adicionar atividade' })).toBeNull();
});

it('mostra só as atividades de hoje, também para quem usava o calendário de conteúdo', async () => {
  localStorage.setItem('orvya.workspace.activities:owner:office', 'content');
  open('content=');
  see();
  expect(await screen.findByText('Atividades do dia')).toBeTruthy();
  // As atividades do dia ficam sem título.
  expect(screen.queryByRole('heading')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Calendário de conteúdo' })).toBeNull();
});

it('sem nenhuma atividade no escritório, avisa que está tudo em dia e oferece adicionar', async () => {
  open('', 0);
  see();
  expect(await screen.findByRole('heading', { name: 'Tudo em dia por aqui' })).toBeTruthy();
  expect(screen.getByText('☕')).toBeTruthy();
  expect(screen.getByText('Você não tem atividades para hoje.')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Adicionar atividade' })).toBeTruthy();
});

const ALL_DONE = { name: 'Todas as atividades do dia concluídas' };

it('com todas as atividades do dia concluídas, comemora e mantém as concluídas embaixo', async () => {
  open('', 2, ['DONE', 'CANCELED']);
  see();
  expect(await screen.findByRole('heading', ALL_DONE)).toBeTruthy();
  expect(screen.getByText('🎉')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Concluídas (1)' })).toBeTruthy();
  expect(screen.queryByRole('heading', { name: 'Tudo em dia por aqui' })).toBeNull();
});

it.each([
  ['a lista toda concluída', ['DONE'], 'Todas as tarefas desta lista concluídas'],
  ['a lista só com canceladas', ['CANCELED'], 'Nenhuma tarefa em aberto nesta lista'],
  ['a lista vazia', [], 'Nenhuma tarefa nesta lista'],
])('avisa n%s', async (_case, statuses, name) => {
  open('list=l1', statuses.length, statuses);
  expect(await screen.findByRole('heading', { name })).toBeTruthy();
});

it('avisa na lixeira vazia', async () => {
  open('trash=1');
  expect(await screen.findByRole('heading', { name: 'A lixeira está vazia' })).toBeTruthy();
});

it('só com atividades canceladas, o dia está livre', async () => {
  open('', 1, ['CANCELED']);
  see();
  expect(await screen.findByRole('heading', { name: 'Tudo em dia por aqui' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Canceladas (1)' })).toBeTruthy();
});

it('com uma atividade aberta, não comemora nem diz que o dia está livre', async () => {
  open('', 2, ['OPEN', 'DONE']);
  see();
  expect(await screen.findByRole('button', { name: 'Concluídas (1)' })).toBeTruthy();
  expect(screen.queryByRole('heading', ALL_DONE)).toBeNull();
  expect(screen.queryByRole('heading', { name: 'Tudo em dia por aqui' })).toBeNull();
});
