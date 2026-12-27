import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { FeedbackProvider } from '@orvya/ui';
import type { MovementHearingSuggestion } from '@orvya/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/lib/api';
import { NotificationsPanel } from './NotificationsPanel';
import type { AlertRow } from './types';

vi.mock('@/app/quickAdd', () => ({ useQuickAdd: () => vi.fn() }));
vi.mock('@/lib/auth', () => ({
  usePerms: () => ({ readOnly: false }),
  useMe: () => ({ user: { id: 'u1' }, tenant: { id: 't1' }, membership: { canAccessFinancial: true } }),
}));

const suggestion = {
  event: 'SCHEDULED',
  action: 'CREATE',
  title: 'Audiência de conciliação',
  movementId: 'mv1',
  date: '2026-12-18',
  time: '14:30',
  previousDate: null,
  modality: 'VIRTUAL',
  location: null,
  meetingUrl: null,
  activities: [],
  canApply: true,
  rule: 'SCHEDULED/AGENDADA_PARA',
  confidence: 0.9,
} as MovementHearingSuggestion;
// Relógio parado em 17/11/2026, 12h de Brasília: a primeira notificação chegou há 5 minutos; as demais, em 13/11/2026.
const NOW = '2026-11-17T15:00:00Z';
const recent = '2026-11-17T14:55:00Z';
const alert = (over: Partial<AlertRow> = {}): AlertRow => ({
  id: 'a1',
  category: 'MOVEMENT',
  title: 'Novo andamento no processo',
  body: 'Audiência designada para 18/12/2026.',
  important: false,
  link: '/app/matters/m1',
  readAt: null,
  createdAt: '2026-11-13T12:00:00Z',
  matter: { id: 'm1', title: 'Silva x Banco', cnjNumber: null },
  contextLabel: 'Silva x Banco',
  ...over,
});

const clients: QueryClient[] = [];
let rows: AlertRow[];
let trashed: AlertRow[];
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(NOW));
  rows = [
    alert({ createdAt: recent, hearingSuggestions: [suggestion] }),
    alert({
      id: 'a2',
      category: 'PUBLICATION',
      title: 'Nova publicação',
      body: 'Linha 1\nLinha 2',
      link: null,
      matter: null,
      contextLabel: null,
    }),
    alert({ id: 'a4', title: 'Andamento já visto', readAt: '2026-11-13T13:00:00Z' }),
  ];
  trashed = [];
  vi.spyOn(api, 'get').mockImplementation(async (path: string, params?: unknown) => {
    if (path === '/alerts/counts')
      return { unread: rows.filter((a) => !a.readAt).length, important: 0, byCategory: {} } as never;
    const filter = (params ?? {}) as { unread?: boolean; trashed?: boolean; category?: string };
    const items = (filter.trashed ? trashed : rows).filter(
      (a) => (!filter.unread || !a.readAt) && (!filter.category || a.category === filter.category),
    );
    return { items, nextCursor: null, total: items.length } as never;
  });
  vi.spyOn(api, 'post').mockResolvedValue({ updated: 1 } as never);
  vi.spyOn(api, 'patch').mockResolvedValue({} as never);
});
afterEach(() => {
  cleanup();
  clients.splice(0).forEach((client) => client.clear());
  vi.restoreAllMocks();
  vi.useRealTimers();
});

function Where() {
  return <span data-testid="where">{useLocation().pathname}</span>;
}

function Host({ onHearing }: { onHearing: (a: AlertRow, s: MovementHearingSuggestion) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        Sino
      </button>
      <NotificationsPanel
        open={open}
        onClose={() => setOpen(false)}
        onHearingSuggestion={(a, s) => {
          setOpen(false);
          onHearing(a, s);
        }}
      />
      <Where />
    </>
  );
}

function renderPanel() {
  const onHearing = vi.fn();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  clients.push(client);
  render(
    <QueryClientProvider client={client}>
      <FeedbackProvider>
        <MemoryRouter initialEntries={['/app/workspace']}>
          <Routes>
            <Route path="*" element={<Host onHearing={onHearing} />} />
          </Routes>
        </MemoryRouter>
      </FeedbackProvider>
    </QueryClientProvider>,
  );
  return {
    onHearing,
    openPanel: async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Sino' }));
      return screen.findByRole('dialog', { name: 'Notificações' });
    },
  };
}

describe('painel de notificações do sino, à direita da tela', () => {
  it('abre nas não lidas, com o contador, e mostra as lidas em "Todas"', async () => {
    const { openPanel } = renderPanel();
    const panel = within(await openPanel());
    expect(panel.getByRole('heading', { name: 'Notificações' })).toBeTruthy();
    const list = await panel.findByRole('list', { name: 'Notificações não lidas' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(2);
    expect(api.get).toHaveBeenCalledWith('/alerts', { unread: true, limit: 20 }, expect.anything());
    const tab = await panel.findByRole('tab', { name: 'Não lidas (2)' });
    expect(tab.getAttribute('aria-selected')).toBe('true');
    fireEvent.keyDown(tab, { key: 'ArrowRight' });
    const read = (await panel.findByText('Andamento já visto')).closest('li')!;
    expect(read.hasAttribute('data-unread')).toBe(false);
    expect(panel.getByRole('tab', { name: 'Todas' }).getAttribute('aria-selected')).toBe('true');
    expect(api.get).toHaveBeenCalledWith('/alerts', { limit: 20 }, expect.anything());
  });

  it('mostra a idade, com a data completa, e o vínculo com a mensagem', async () => {
    const { openPanel } = renderPanel();
    const panel = within(await openPanel());
    const first = (await panel.findByText('Novo andamento no processo')).closest('li')!;
    expect(within(first).getByText('5 min')).toBeTruthy();
    expect(within(first).getByText('Silva x Banco')).toBeTruthy();
    expect(within(first).getByText('Audiência designada para 18/12/2026.')).toBeTruthy();
    const older = panel.getByText('Nova publicação').closest('li')!;
    expect(within(older).getByText('4 d').getAttribute('datetime')).toBe('2026-11-13T12:00:00Z');
  });

  it('filtra pelo tipo e mostra o vazio do tipo sem tirar o filtro', async () => {
    const { openPanel } = renderPanel();
    const panel = within(await openPanel());
    await panel.findByText('Novo andamento no processo');
    fireEvent.click(panel.getByRole('button', { name: 'Tipo: Todos' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Financeiro' }));
    expect(await panel.findByText('Nenhuma notificação deste tipo')).toBeTruthy();
    expect(api.get).toHaveBeenCalledWith(
      '/alerts',
      { unread: true, category: 'FINANCIAL', limit: 20 },
      expect.anything(),
    );
    expect(panel.getByRole('button', { name: 'Tipo: Financeiro' })).toBeTruthy();
  });

  it('exclui uma notificação na hora e a traz de volta se a API recusar', async () => {
    vi.mocked(api.post).mockRejectedValueOnce(new Error('Sem conexão'));
    const { openPanel } = renderPanel();
    const panel = within(await openPanel());
    await panel.findByText('Nova publicação');
    fireEvent.click(panel.getByRole('button', { name: 'Excluir: Nova publicação' }));
    expect(api.post).toHaveBeenCalledWith('/alerts/bulk', {
      action: 'TRASH',
      items: [{ id: 'a2', createdAt: '2026-11-13T12:00:00Z' }],
    });
    await waitFor(() => expect(panel.queryByText('Nova publicação')).toBeNull());
    expect(await panel.findByText('Nova publicação')).toBeTruthy();
  });

  it('a seleção troca o filtro pelas ações e vale só para as escolhidas', async () => {
    const { openPanel } = renderPanel();
    const panel = within(await openPanel());
    await panel.findByText('Nova publicação');
    fireEvent.click(panel.getByRole('checkbox', { name: 'Selecionar Nova publicação' }));
    expect(panel.getByText('1 selecionada')).toBeTruthy();
    expect(panel.queryByRole('button', { name: /^Tipo:/ })).toBeNull();
    fireEvent.click(panel.getByRole('button', { name: 'Marcar como lida' }));
    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith('/alerts/bulk', {
        action: 'READ',
        items: [{ id: 'a2', createdAt: '2026-11-13T12:00:00Z' }],
      }),
    );
    expect(await panel.findByRole('button', { name: 'Tipo: Todos' })).toBeTruthy();
  });

  it('"Selecionar tudo" age sobre a aba inteira, até a notificação mais nova à vista', async () => {
    const { openPanel } = renderPanel();
    const panel = within(await openPanel());
    await panel.findByText('Nova publicação');
    fireEvent.click(panel.getByRole('checkbox', { name: 'Selecionar tudo' }));
    expect(panel.getByText('2 selecionadas')).toBeTruthy();
    fireEvent.click(panel.getByRole('button', { name: 'Excluir' }));
    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith('/alerts/bulk', {
        action: 'TRASH',
        scope: { unread: true, before: recent },
      }),
    );
  });

  it('excluir todas as não lidas não some com a que acabou de ser lida', async () => {
    const { openPanel } = renderPanel();
    const panel = within(await openPanel());
    await panel.findByText('Nova publicação');
    fireEvent.click(panel.getByRole('button', { name: 'Marcar como lida: Nova publicação' }));
    await panel.findByRole('button', { name: 'Marcar como não lida: Nova publicação' });
    fireEvent.click(panel.getByRole('checkbox', { name: 'Selecionar tudo' }));
    // O servidor só exclui a que ainda não foi lida.
    rows = [{ ...rows[1], readAt: recent }, rows[2]];
    fireEvent.click(panel.getByRole('button', { name: 'Excluir' }));
    await waitFor(() => expect(panel.queryByText('Nova publicação')).toBeNull());
    fireEvent.click(panel.getByRole('tab', { name: 'Todas' }));
    expect(await panel.findByText('Nova publicação')).toBeTruthy();
    expect(panel.queryByText('Novo andamento no processo')).toBeNull();
  });

  it('a lixeira mostra as excluídas, que podem ser restauradas', async () => {
    trashed = [alert({ id: 'a9', title: 'Aviso excluído', readAt: recent })];
    const { openPanel } = renderPanel();
    const panel = within(await openPanel());
    fireEvent.click(panel.getByRole('tab', { name: 'Lixeira' }));
    await panel.findByText('Aviso excluído');
    trashed = [];
    fireEvent.click(panel.getByRole('button', { name: 'Restaurar: Aviso excluído' }));
    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith('/alerts/bulk', {
        action: 'RESTORE',
        items: [{ id: 'a9', createdAt: '2026-11-13T12:00:00Z' }],
      }),
    );
    expect(await panel.findByText('Nenhuma notificação excluída')).toBeTruthy();
  });

  it('o botão de leitura alterna entre lida e não lida, e a notificação fica no lugar até fechar o painel', async () => {
    const { openPanel } = renderPanel();
    const panel = within(await openPanel());
    const item = (await panel.findByText('Nova publicação')).closest('li')!;
    fireEvent.click(within(item).getByRole('button', { name: 'Marcar como lida: Nova publicação' }));
    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith('/alerts/a2/read', { createdAt: '2026-11-13T12:00:00Z' }),
    );
    await waitFor(() => expect(item.hasAttribute('data-unread')).toBe(false));
    expect(item.isConnected).toBe(true);
    fireEvent.click(within(item).getByRole('button', { name: 'Marcar como não lida: Nova publicação' }));
    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith('/alerts/a2/unread', { createdAt: '2026-11-13T12:00:00Z' }),
    );
  });

  it('mostra as sugestões de audiência e abre a ação fora do painel, que fecha antes', async () => {
    const { openPanel, onHearing } = renderPanel();
    const panel = within(await openPanel());
    fireEvent.click(
      await panel.findByRole('button', { name: 'Sugestão: Criar audiência · 18/12/2026 · 14:30 · Virtual' }),
    );
    expect(onHearing).toHaveBeenCalledWith(expect.objectContaining({ id: 'a1' }), suggestion);
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Notificações' })).toBeNull());
  });

  it('abrir uma notificação marca como lida, leva ao vínculo e fecha o painel', async () => {
    const { openPanel } = renderPanel();
    const panel = within(await openPanel());
    fireEvent.click(await panel.findByText('Novo andamento no processo'));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/alerts/a1/read', { createdAt: recent }));
    expect(screen.getByTestId('where').textContent).toBe('/app/matters/m1');
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Notificações' })).toBeNull());
  });

  it('leva à página completa e às preferências, e fecha o painel', async () => {
    const { openPanel } = renderPanel();
    fireEvent.click(within(await openPanel()).getByRole('button', { name: 'Ver todas na página' }));
    expect(screen.getByTestId('where').textContent).toBe('/app/alerts');
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Notificações' })).toBeNull());
    fireEvent.click(within(await openPanel()).getByRole('button', { name: 'Escolher o que receber' }));
    expect(screen.getByTestId('where').textContent).toBe('/app/profile/notifications');
  });

  it('fecha com Esc, com o clique fora e pelo X', async () => {
    const { openPanel } = renderPanel();
    await openPanel();
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Notificações' })).toBeNull());
    await openPanel();
    const overlay = document.querySelector('[data-slot$="-overlay"]')!;
    fireEvent.pointerDown(overlay, { button: 0 });
    fireEvent.click(overlay);
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Notificações' })).toBeNull());
    const panel = await openPanel();
    fireEvent.click(within(panel).getByRole('button', { name: 'Fechar' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Notificações' })).toBeNull());
  });

  it('mostra o vazio sem a barra de seleção', async () => {
    rows = [];
    const { openPanel } = renderPanel();
    const panel = within(await openPanel());
    expect(await panel.findByText('Tudo em dia')).toBeTruthy();
    expect(panel.queryByRole('checkbox')).toBeNull();
  });
});

it('preserva as notificações ao falhar a próxima página e repete só essa página pelo botão', async () => {
  let fail = true;
  const nextPage = vi.fn(() => {
    if (fail) throw new Error('Sem conexão');
    return { items: [alert({ id: 'b1', title: 'Notificação antiga' })], nextCursor: null, total: 4 };
  });
  vi.mocked(api.get).mockImplementation(async (path, params) => {
    if (path === '/alerts/counts') return { unread: 0, important: 0, byCategory: {} } as never;
    return (params?.cursor === 'p2' ? nextPage() : { items: rows, nextCursor: 'p2', total: 4 }) as never;
  });
  const { openPanel } = renderPanel();
  const panel = within(await openPanel());
  const retry = await panel.findByRole('button', { name: 'Tentar novamente' });
  const item = panel.getByText('Novo andamento no processo');
  fireEvent.scroll(item.closest('[data-slot="modal-body"]')!);
  expect(nextPage).toHaveBeenCalledTimes(1);
  fail = false;
  fireEvent.click(retry);
  expect(await panel.findByText('Notificação antiga')).toBeTruthy();
  expect(item.isConnected).toBe(true);
  expect(nextPage).toHaveBeenCalledTimes(2);
});

it('carrega a página seguinte só quando a rolagem chega ao fim da lista, sem botão "Mostrar mais"', async () => {
  vi.mocked(api.get).mockImplementation(async (path: string, params?: unknown) => {
    if (path === '/alerts/counts') return { unread: 0, important: 0, byCategory: {} } as never;
    const cursor = (params as { cursor?: string } | undefined)?.cursor;
    return (
      cursor === 'p2'
        ? {
            items: [alert({ id: 'b1', title: 'Notificação antiga', readAt: '2026-11-10T12:00:00Z' })],
            nextCursor: null,
            total: 4,
          }
        : { items: rows, nextCursor: 'p2', total: 4 }
    ) as never;
  });
  // A lista transborda o painel: 1.000 px de conteúdo em 400 px visíveis.
  const proto = HTMLElement.prototype;
  const original = {
    scrollHeight: Object.getOwnPropertyDescriptor(proto, 'scrollHeight'),
    clientHeight: Object.getOwnPropertyDescriptor(proto, 'clientHeight'),
  };
  Object.defineProperty(proto, 'scrollHeight', { configurable: true, get: () => 1000 });
  Object.defineProperty(proto, 'clientHeight', { configurable: true, get: () => 400 });
  try {
    const { openPanel } = renderPanel();
    const panel = within(await openPanel());
    await panel.findByText('Novo andamento no processo');
    expect(panel.queryByRole('button', { name: 'Mostrar mais' })).toBeNull();
    const scroller = panel.getByText('Novo andamento no processo').closest('[data-slot="modal-body"]')!;
    const nextPageCalls = () =>
      vi
        .mocked(api.get)
        .mock.calls.filter(
          ([path, params]) => path === '/alerts' && (params as { cursor?: string }).cursor === 'p2',
        );
    Object.defineProperty(scroller, 'scrollTop', { configurable: true, value: 300 });
    fireEvent.scroll(scroller);
    expect(nextPageCalls()).toHaveLength(0);
    Object.defineProperty(scroller, 'scrollTop', { configurable: true, value: 600 });
    fireEvent.scroll(scroller);
    expect(await panel.findByText('Notificação antiga')).toBeTruthy();
    expect(nextPageCalls()).toHaveLength(1);
  } finally {
    for (const [key, descriptor] of Object.entries(original)) {
      if (descriptor) Object.defineProperty(proto, key, descriptor);
      else delete (proto as unknown as Record<string, unknown>)[key];
    }
  }
});
