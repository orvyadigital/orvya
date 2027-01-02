import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { FeedbackProvider } from '@orvya/ui';
import { afterEach, expect, it, vi } from 'vitest';
import { api, ApiError } from '@/lib/api';
import type { ConversationDetail, Summary } from './api';
import ConversationsPage from './ConversationsPage';

vi.mock('@/lib/auth', () => ({
  ME_KEY: ['auth', 'me'],
  useMe: () => ({ user: { id: 'owner' }, features: { whatsapp: true } }),
  usePerms: () => ({ can: () => true, canCreateActivity: () => true, readOnly: false }),
}));
vi.mock('@/app/quickAdd', () => ({ useQuickAdd: () => vi.fn() }));
const assistant = vi.hoisted(() => ({ available: true, openCaptain: vi.fn() }));
vi.mock('@/modules/captain/assistant/CaptainAssistant', () => ({
  useOptionalCaptainAssistant: () => assistant,
}));
// As mensagens e a caixa têm os próprios testes.
vi.mock('./Thread', () => ({ Thread: () => null }));
// A janela da Meta não abre no teste.
vi.mock('./embeddedSignup', () => ({ loadSdk: async () => ({}), openSignup: vi.fn() }));
const saveBlob = vi.hoisted(() => vi.fn());
vi.mock('@/lib/saveBlob', () => ({ saveBlob }));

const conversation = (id: string, profileName: string | null): ConversationDetail => ({
  id,
  connectionId: 'n1',
  phone: '(11) 98765-4321',
  profileName,
  name: profileName ?? '(11) 98765-4321',
  contact: null,
  assignedTo: null,
  status: 'OPEN',
  aiState: 'IDLE',
  handoffReason: null,
  unread: 0,
  lastMessageAt: null,
  lastPreview: null,
  lastDirection: null,
  windowEndsAt: null,
  blocked: false,
  lists: [],
  pinned: false,
  favorite: false,
  muted: false,
  markedUnread: false,
  matter: null,
  secrecy: false,
  suggestions: [],
});
const CONVERSATIONS = [
  conversation('c1', 'Maria da Silva'),
  conversation('c2', 'Ana'),
  conversation('c3', null),
];
const CONTACTS = [
  { id: 'p1', name: 'Álvaro Souza', phones: [{ type: 'MOBILE', number: '(11) 91111-1111' }] },
  {
    id: 'p2',
    name: 'Bruna Lima',
    phones: [
      { type: 'HOME', number: '(11) 3222-2222' },
      { type: 'WHATSAPP', number: '(11) 92222-2222' },
    ],
  },
  { id: 'p3', name: 'Caio Reis', phones: [] },
];
const summary: Summary = {
  connections: [
    {
      id: 'n1',
      name: 'Recepção',
      displayPhone: '(11) 3333-4444',
      mode: 'CLOUD',
      status: 'ACTIVE',
      suspended: false,
      aiMode: 'OFF',
      needsPin: false,
      historySync: null,
      historyProgress: null,
    },
  ],
  unread: 0,
  mine: 0,
  unassigned: 0,
  lists: [{ id: 't1', name: 'Urgentes', color: 'red' }],
  boxes: { MINE: 2 },
  transcription: false,
  ai: false,
};
const clients: QueryClient[] = [];

afterEach(() => {
  cleanup();
  clients.splice(0).forEach((client) => client.clear());
  localStorage.clear();
  vi.restoreAllMocks();
});

function open(id: string, other: (path: string) => unknown = () => []) {
  vi.spyOn(api, 'get').mockImplementation((async (path: string) => {
    if (path === '/whatsapp/summary') return summary;
    if (path === '/whatsapp/conversations') return { items: CONVERSATIONS, nextCursor: null };
    if (path === '/contacts') return { items: CONTACTS, nextCursor: null, total: 3, totalAll: 3 };
    return CONVERSATIONS.find((c) => path === `/whatsapp/conversations/${c.id}`) ?? other(path);
  }) as never);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  clients.push(client);
  render(
    <QueryClientProvider client={client}>
      <FeedbackProvider>
        <MemoryRouter initialEntries={[`/app/crm/conversas/${id}`]}>
          <Routes>
            <Route path="/app/crm/conversas/:id" element={<ConversationsPage />} />
          </Routes>
        </MemoryRouter>
      </FeedbackProvider>
    </QueryClientProvider>,
  );
}
const panel = () => screen.queryByRole('complementary', { name: 'Dados do contato' });

it('embaixo do nome fica o telefone, sem dica', async () => {
  open('c1');
  const region = await screen.findByRole('region', { name: 'Conversa com Maria da Silva' });
  expect(within(region).getByText('(11) 98765-4321')).toBeTruthy();
  expect(screen.queryByText(/clique para mostrar/)).toBeNull();
});

it('os dados do contato começam abertos, fecham no X e voltam pelo nome', async () => {
  open('c1');
  const name = await screen.findByRole('button', { name: 'Maria da Silva' });
  expect(panel()).not.toBeNull();
  expect(name.getAttribute('aria-expanded')).toBe('true');

  fireEvent.click(within(panel()!).getByRole('button', { name: 'Fechar dados do contato' }));
  expect(panel()).toBeNull();
  expect(name.getAttribute('aria-expanded')).toBe('false');
  expect(document.activeElement).toBe(name);

  fireEvent.click(name);
  expect(panel()).not.toBeNull();
});

it('os pedidos prontos ao Orvya IA falam desta conversa, sem o nome dela', async () => {
  summary.ai = true;
  try {
    open('c1');
    await screen.findByRole('button', { name: 'Maria da Silva' });
    fireEvent.click(within(panel()!).getByRole('tab', { selected: false }));
    for (const label of ['Resumir a conversa', 'Sugerir uma resposta', 'Próximos passos'])
      fireEvent.click(within(panel()!).getByRole('button', { name: label }));
    const sent = assistant.openCaptain.mock.calls.map(([request]) => request.send as string);
    expect(sent).toHaveLength(3);
    for (const text of sent) {
      expect(text).toContain('esta conversa do WhatsApp');
      expect(text).not.toContain('Maria da Silva');
    }
  } finally {
    summary.ai = false;
  }
});

it('sem resposta do servidor, a tela oferece buscar de novo em vez de dizer que não há nada', async () => {
  CONVERSATIONS[0]!.contact = { id: 'p1', name: 'Maria da Silva', isClient: true };
  try {
    let down = true;
    open('c1', (path) => {
      if (down && ['/messages/context', '/consultations', '/tags'].includes(path))
        throw new TypeError('Failed to fetch');
      if (path === '/messages/context') return { matters: [{ id: 'm1', title: 'Inventário' }] };
      return path === '/consultations' ? { items: [] } : [];
    });
    const retries = () => screen.getAllByRole('button', { name: /Tentar de novo/ });
    await waitFor(() => expect(retries()).toHaveLength(2));
    const [matters, consultations] = retries();
    expect(screen.queryByText('Nenhum processo.')).toBeNull();
    expect(screen.queryByText('Nenhum atendimento.')).toBeNull();
    fireEvent.keyDown(document.body, { key: '#' });
    const dialog = await screen.findByRole('dialog', { name: 'Etiquetas da conversa' });
    expect(await within(dialog).findByRole('button', { name: 'Tentar novamente' })).toBeTruthy();
    expect(within(dialog).queryByText('Nenhuma etiqueta cadastrada.')).toBeNull();

    down = false;
    fireEvent.click(matters!);
    expect(await screen.findByText('Inventário')).toBeTruthy();
    fireEvent.click(consultations!);
    expect(await screen.findByText('Nenhum atendimento.')).toBeTruthy();
  } finally {
    CONVERSATIONS[0]!.contact = null;
  }
});

it('se a lista de quem atende a conversa não vem, dá para atribuir a quem atende algum número', async () => {
  summary.people = [{ id: 'u1', name: 'Paula Responsável', open: 1 }];
  try {
    open('c1', (path) => {
      if (path.endsWith('/people')) throw new TypeError('Failed to fetch');
      return [];
    });
    await screen.findByRole('button', { name: 'Maria da Silva' });
    fireEvent.keyDown(document.body, { key: 'a' });
    expect(await screen.findByRole('option', { name: 'Paula Responsável' })).toBeTruthy();
  } finally {
    delete summary.people;
  }
});

it('quem deixou de atender o número continua no campo Responsável da conversa', async () => {
  CONVERSATIONS[0]!.assignedTo = { id: 'u9', name: 'Quem Saiu' };
  try {
    open('c1', (path) => (path.endsWith('/people') ? [{ id: 'u1', name: 'Paula' }] : []));
    const field = await screen.findByRole<HTMLSelectElement>('combobox', { name: 'Responsável' });
    await within(field).findByRole('option', { name: 'Paula' });
    expect(field.selectedOptions[0]!.label).toBe('Quem Saiu');
  } finally {
    CONVERSATIONS[0]!.assignedTo = null;
  }
});

it('uma atualização que falha não derruba a lista nem a conversa aberta; a que some, sim', async () => {
  open('c1');
  await screen.findByRole('button', { name: 'Maria da Silva' });
  const get = vi.spyOn(api, 'get').mockRejectedValue(new TypeError('Failed to fetch'));
  await act(() => clients[0].refetchQueries());
  expect(get).toHaveBeenCalledWith('/whatsapp/summary', undefined, expect.anything());
  expect(screen.getByRole('region', { name: 'Conversa com Maria da Silva' })).toBeTruthy();
  expect(await row(/Ana/)).toBeTruthy();

  get.mockImplementation((async (path: string) => {
    if (path === '/whatsapp/summary') return summary;
    throw new ApiError(404, 'NOT_FOUND', 'Conversa não encontrada.');
  }) as never);
  await act(() => clients[0].refetchQueries());
  expect(await screen.findByText('Conversa não encontrada')).toBeTruthy();
});

it('o painel fechado continua fechado ao trocar de conversa', async () => {
  open('c1');
  await screen.findByRole('button', { name: 'Maria da Silva' });
  fireEvent.click(within(panel()!).getByRole('button', { name: 'Fechar dados do contato' }));
  fireEvent.click(await row(/Ana/));
  await screen.findByRole('button', { name: 'Ana' });
  expect(panel()).toBeNull();
});

it('cada conversa da lista tem o avatar com as iniciais ou, sem nome, o ícone', async () => {
  open('c1');
  const list = await screen.findByRole('complementary', { name: 'Lista de conversas' });
  await within(list).findByRole('link', { name: /Ana/ });
  const avatars = [...list.querySelectorAll('[data-slot="avatar-fallback"]')];
  expect(avatars.map((a) => a.textContent)).toEqual(['MS', 'A', '']);
  expect(avatars[2].querySelector('svg')).not.toBeNull();
});

const row = async (name: RegExp) => {
  const list = await screen.findByRole('complementary', { name: 'Lista de conversas' });
  return within(list).findByRole('link', { name });
};

it('a lista mostra a situação do que saiu do escritório e o ícone do tipo, sem "Escritório:"', async () => {
  const sent = CONVERSATIONS[0];
  const lastMessage = {
    id: 'm9',
    direction: 'OUT' as const,
    preview: 'Documento',
    type: 'document',
    text: null,
    mediaName: 'contrato.pdf',
    status: 'READ' as const,
  };
  Object.assign(sent, { lastMessage, lastPreview: 'Documento', lastDirection: 'OUT' });
  Object.assign(CONVERSATIONS[1], { lastPreview: 'Bom dia', lastDirection: 'OUT' });
  open('c1');
  const link = await row(/Maria da Silva/);
  expect(link.textContent).toContain('Lida');
  expect(link.textContent).toContain('contrato.pdf');
  expect(link.textContent).not.toContain('Escritório');
  expect(link.querySelector('[data-symbol="file-alt"]')).not.toBeNull();
  // Uma API anterior só manda a prévia pronta.
  expect((await row(/Ana/)).textContent).toContain('Bom dia');
  Object.assign(sent, { lastMessage: undefined, lastPreview: null, lastDirection: null });
  Object.assign(CONVERSATIONS[1], { lastPreview: null, lastDirection: null });
});
const labels = () => screen.getAllByRole('menuitem').map((item) => item.textContent);

it('o botão direito e os três pontos abrem o mesmo menu da conversa', async () => {
  open('c1');
  fireEvent.contextMenu(await row(/Ana/));
  // Sem mensagem nas últimas 24 horas não há como bloquear; sem mensagem nenhuma, nada a limpar.
  const expected = [
    'Fechar conversa',
    'Atribuir',
    'Adiar',
    'Marcar como prioridade',
    'Etiquetas',
    'Silenciar notificações',
    'Fixar conversa',
    'Marcar como não lida',
    'Adicionar aos favoritos',
    'Apagar conversa',
  ];
  expect(labels()).toEqual(expected);
  fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
  await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());

  fireEvent.click(screen.getByRole('button', { name: 'Opções da conversa com Ana' }));
  expect(labels()).toEqual(expected);
});

it('fixar grava só a marca da própria pessoa', async () => {
  open('c1');
  const patch = vi.spyOn(api, 'patch').mockResolvedValue({ ...CONVERSATIONS[1], pinned: true });
  fireEvent.contextMenu(await row(/Ana/));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Fixar conversa' }));
  await waitFor(() =>
    expect(patch).toHaveBeenCalledWith('/whatsapp/conversations/c2/state', { pinned: true }),
  );
});

it('apagar pede confirmação e diz que vale para todo o escritório', async () => {
  open('c1');
  const del = vi.spyOn(api, 'del').mockResolvedValue(undefined);
  fireEvent.contextMenu(await row(/Ana/));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Apagar conversa' }));
  const dialog = await screen.findByRole('dialog', { name: 'Apagar esta conversa?' });
  expect(dialog.textContent).toContain('para todo o escritório');
  expect(dialog.textContent).toContain('notas internas');
  expect(del).not.toHaveBeenCalled();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Apagar conversa' }));
  await waitFor(() => expect(del).toHaveBeenCalledWith('/whatsapp/conversations/c2'));
});

const boxes = () => screen.findByRole('navigation', { name: 'Caixas' });

it('a etiqueta escolhida nas caixas vira filtro', async () => {
  open('c1');
  fireEvent.click(within(await boxes()).getByRole('button', { name: 'Urgentes' }));
  await waitFor(() =>
    expect(api.get).toHaveBeenCalledWith(
      '/whatsapp/conversations',
      expect.objectContaining({ box: 'ALL', tagId: 't1' }),
      expect.anything(),
    ),
  );
  expect(screen.getByRole('heading', { level: 2, name: 'Urgentes' })).toBeTruthy();
});

it('a caixa mostra quantas abertas tem, e a situação filtra dentro dela', async () => {
  open('c1');
  fireEvent.click(within(await boxes()).getByRole('button', { name: /^Minhas/ }));
  const status = await screen.findByRole('button', { name: /^Situação: 2 Abertas$/ });
  fireEvent.pointerDown(status, { button: 0 });
  fireEvent.click(status);
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Adiadas' }));
  await waitFor(() =>
    expect(api.get).toHaveBeenCalledWith(
      '/whatsapp/conversations',
      expect.objectContaining({ box: 'MINE', status: 'SNOOZED' }),
      expect.anything(),
    ),
  );
});

it('as escolhidas são fechadas juntas', async () => {
  open('c1');
  await row(/Ana/);
  const patch = vi.spyOn(api, 'patch').mockResolvedValue({ ...CONVERSATIONS[1], status: 'CLOSED' });
  for (const name of ['Maria da Silva', 'Ana'])
    fireEvent.click(screen.getByRole('checkbox', { name: `Escolher a conversa com ${name}` }));
  const chosen = screen.getByRole('group', { name: 'Conversas escolhidas' });
  expect(chosen.textContent).toContain('2 escolhidas');
  fireEvent.click(within(chosen).getByRole('button', { name: 'Fechar' }));
  await waitFor(() => expect(patch).toHaveBeenCalledTimes(2));
  for (const id of ['c1', 'c2'])
    expect(patch).toHaveBeenCalledWith(`/whatsapp/conversations/${id}`, { status: 'CLOSED' });
  await waitFor(() => expect(screen.queryByRole('group', { name: 'Conversas escolhidas' })).toBeNull());
});

it('o Ctrl+K abre os comandos, e as teclas agem sobre a conversa aberta', async () => {
  open('c1');
  await screen.findByRole('button', { name: 'Maria da Silva' });
  const patch = vi.spyOn(api, 'patch').mockResolvedValue({ ...CONVERSATIONS[0], priority: true });
  fireEvent.keyDown(document.body, { key: 'p' });
  await waitFor(() => expect(patch).toHaveBeenCalledWith('/whatsapp/conversations/c1', { priority: true }));

  fireEvent.keyDown(document.body, { key: 'k', ctrlKey: true });
  const field = await screen.findByRole('combobox', { name: 'Comandos da caixa de entrada' });
  fireEvent.change(field, { target: { value: 'adiar' } });
  fireEvent.keyDown(field, { key: 'Enter' });
  const when = await screen.findByRole('combobox', { name: 'Adiar a conversa' });
  fireEvent.change(when, { target: { value: '2 horas' } });
  fireEvent.keyDown(when, { key: 'Enter' });
  await waitFor(() =>
    expect(patch).toHaveBeenCalledWith('/whatsapp/conversations/c1', { snoozedUntil: expect.any(String) }),
  );
});

it('as teclas não agem enquanto a pessoa escreve', async () => {
  open('c1');
  await row(/Ana/);
  const patch = vi.spyOn(api, 'patch').mockResolvedValue(CONVERSATIONS[0]);
  fireEvent.click(screen.getByRole('button', { name: 'Pesquisar conversas' }));
  fireEvent.keyDown(screen.getByRole('searchbox', { name: 'Procurar conversa' }), { key: 'c' });
  expect(patch).not.toHaveBeenCalled();
});

it('em tabela, a lista mostra o responsável e a situação', async () => {
  CONVERSATIONS[1]!.assignedTo = { id: 'u1', name: 'Paula Responsável' };
  try {
    open('c1');
    await row(/Ana/);
    fireEvent.click(screen.getByRole('button', { name: 'Ver em tabela' }));
    const line = within(await screen.findByRole('table')).getByRole('row', { name: /Paula Responsável/ });
    expect(line.textContent).toContain('Aberta');
  } finally {
    CONVERSATIONS[1]!.assignedTo = null;
  }
});

it('trocar entre lista e tabela não recria a conversa aberta', async () => {
  open('c1');
  const region = await screen.findByRole('region', { name: 'Conversa com Maria da Silva' });
  fireEvent.click(screen.getByRole('button', { name: 'Ver em tabela' }));
  await screen.findByRole('table');
  expect(region.isConnected).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Ver em lista' }));
  await waitFor(() => expect(screen.queryByRole('table')).toBeNull());
  expect(region.isConnected).toBe(true);
});

it('as notificações abrem no lugar da lista, com os padrões do WhatsApp', async () => {
  open('c1');
  fireEvent.click(await screen.findByRole('button', { name: 'Gerenciar' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Notificações' }));
  const checked = (name: string) => screen.getByRole('switch', { name }).getAttribute('aria-checked');
  expect(checked('Mostrar notificações de reações')).toBe('false');
  expect(checked('Reproduzir som')).toBe('true');
  expect(checked('Mostrar prévia')).toBe('true');
  expect(checked('Reproduzir sons ao enviar mensagens')).toBe('false');

  const put = vi.spyOn(api, 'put').mockResolvedValue({});
  fireEvent.click(screen.getByRole('switch', { name: 'Mostrar prévia' }));
  await waitFor(() =>
    expect(put).toHaveBeenCalledWith('/me/preferences', {
      notificationPrefs: { whatsappWeb: { preview: false } },
    }),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Fechar notificações' }));
  expect(await row(/Ana/)).not.toBeNull();
});

it('a lista em cartões não mostra o responsável', async () => {
  CONVERSATIONS[1]!.assignedTo = { id: 'u1', name: 'Paula Responsável' };
  try {
    open('c1');
    expect(await row(/Ana/)).not.toBeNull();
    expect(screen.queryByText('Paula Responsável')).toBeNull();
  } finally {
    CONVERSATIONS[1]!.assignedTo = null;
  }
});

const startNew = async () => {
  open('c1');
  fireEvent.click(await screen.findByRole('button', { name: 'Nova conversa' }));
  return screen.findByRole('button', { name: /Álvaro Souza/ });
};

it('a nova conversa abre no lugar da lista, com os contatos por letra e um telefone por linha', async () => {
  const post = vi.spyOn(api, 'post').mockResolvedValue(CONVERSATIONS[1]);
  await startNew();
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Pesquisar conversas' })).toBeNull();
  expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['A', 'B', 'C']);
  const [first, second] = screen.getAllByRole('button', { name: /Bruna Lima/ });
  expect(first!.textContent).toContain('(11) 92222-2222');
  expect(second!.textContent).toContain('(11) 3222-2222');
  fireEvent.click(first!);
  await waitFor(() =>
    expect(post).toHaveBeenCalledWith('/whatsapp/conversations', {
      connectionId: 'n1',
      phone: '(11) 92222-2222',
      contactId: 'p2',
    }),
  );
  // A conversa abre, e a lista volta.
  expect(await screen.findByRole('button', { name: 'Pesquisar conversas' })).toBeTruthy();
});

it('o contato sem telefone leva ao teclado, que inicia a conversa ligada a ele', async () => {
  const post = vi.spyOn(api, 'post').mockResolvedValue(CONVERSATIONS[1]);
  await startNew();
  fireEvent.click(screen.getByRole('button', { name: /Caio Reis/ }));
  expect(screen.getByText('Insira o telefone de Caio Reis para iniciar uma conversa')).toBeTruthy();
  for (const key of '119333333334') fireEvent.click(screen.getByRole('button', { name: key }));
  fireEvent.click(screen.getByRole('button', { name: 'Apagar' }));
  fireEvent.click(screen.getByRole('button', { name: /Caio Reis/ }));
  await waitFor(() =>
    expect(post).toHaveBeenCalledWith('/whatsapp/conversations', {
      connectionId: 'n1',
      phone: '11933333333',
      contactId: 'p3',
    }),
  );
});

it('na nova conversa, o Esc volta uma tela por vez e o telefone incompleto é avisado', async () => {
  await startNew();
  fireEvent.click(screen.getByRole('button', { name: 'Digitar um telefone' }));
  const field = screen.getByRole('textbox', { name: 'Telefone' });
  fireEvent.change(field, { target: { value: '1193' } });
  fireEvent.submit(field);
  expect(screen.getByRole('alert').textContent).toBe('Informe o telefone com DDD.');
  fireEvent.keyDown(field, { key: 'Escape' });
  fireEvent.keyDown(await screen.findByRole('searchbox', { name: 'Pesquisar contato ou telefone' }), {
    key: 'Escape',
  });
  expect(await screen.findByRole('button', { name: 'Pesquisar conversas' })).toBeTruthy();
});

it('o alto da conversa fecha e adia, e as demais ações ficam nos três pontos', async () => {
  open('c1');
  const region = await screen.findByRole('region', { name: 'Conversa com Maria da Silva' });
  const patch = vi.spyOn(api, 'patch').mockResolvedValue({ ...CONVERSATIONS[0], status: 'CLOSED' });
  expect(within(region).getByRole('button', { name: 'Adiar' })).toBeTruthy();
  fireEvent.click(within(region).getByRole('button', { name: 'Mais ações' }));
  expect(labels()).toContain('Exportar como texto');
  expect(labels()).not.toContain('Fechar conversa');
  fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
  await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
  fireEvent.click(within(region).getByRole('button', { name: 'Fechar' }));
  await waitFor(() => expect(patch).toHaveBeenCalledWith('/whatsapp/conversations/c1', { status: 'CLOSED' }));
  expect(await within(region).findByRole('button', { name: 'Reabrir' })).toBeTruthy();
});

it('a exportação espera a anterior terminar e avisa quando a conversa não coube inteira', async () => {
  let pages = 0;
  let answer = () => {};
  const waiting = new Promise<void>((resolve) => {
    answer = resolve;
  });
  open('c1', async (path) => {
    if (!path.endsWith('/messages')) return [];
    pages++;
    await waiting;
    return {
      items: [{ id: `m${pages}`, direction: 'IN', type: 'text', body: 'Oi', sentAt: '2027-01-02T12:00:00Z' }],
      hasMore: true,
    };
  });
  const region = await screen.findByRole('region', { name: 'Conversa com Maria da Silva' });
  const item = () => {
    fireEvent.click(within(region).getByRole('button', { name: 'Mais ações' }));
    return screen.getByRole('menuitem', { name: 'Exportar como texto' });
  };
  fireEvent.click(item());
  expect(await screen.findByText('Exportando a conversa…')).toBeTruthy();
  await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
  const again = item();
  expect(again.hasAttribute('data-disabled')).toBe(true);

  answer();
  expect(await screen.findByText('O arquivo não traz a conversa inteira.')).toBeTruthy();
  expect(screen.getByText('Só as 200 mensagens mais recentes: as anteriores ficaram de fora.')).toBeTruthy();
  expect(pages).toBe(200);
  expect(saveBlob).toHaveBeenCalledOnce();
  await waitFor(() => expect(again.hasAttribute('data-disabled')).toBe(false));
});

it('a largura da lista respeita os limites, fica guardada e volta ao padrão', async () => {
  open('c1');
  const grip = await screen.findByRole('separator', { name: 'Largura da lista de conversas' });
  grip.setPointerCapture = vi.fn();
  const width = () =>
    screen.getByRole('complementary', { name: 'Lista de conversas' }).style.getPropertyValue('--wa-list-w');
  // O jsdom não tem PointerEvent: a posição só chega por um evento de mouse com o nome do de ponteiro.
  const pointer = (type: string, clientX: number) =>
    fireEvent(
      grip,
      Object.assign(new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX }), {
        pointerId: 1,
      }),
    );
  const drag = (to: number) => {
    pointer('pointerdown', 300);
    pointer('pointermove', to);
    pointer('pointerup', to);
  };
  expect(width()).toBe('');
  drag(2000);
  expect(width()).toBe('480px');
  expect(localStorage.getItem('orvya.whatsapp.list.width')).toBe('480');
  drag(-2000);
  expect(width()).toBe('260px');
  fireEvent.keyDown(grip, { key: 'ArrowRight' });
  expect(width()).toBe('276px');
  fireEvent.doubleClick(grip);
  expect(width()).toBe('');
  expect(localStorage.getItem('orvya.whatsapp.list.width')).toBeNull();
});

function openWithoutNumbers(connections: object) {
  vi.spyOn(api, 'get').mockImplementation((async (path: string) => {
    if (path === '/whatsapp/summary') return { ...summary, connections: [] };
    return path === '/whatsapp/connections' ? connections : [];
  }) as never);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  clients.push(client);
  render(
    <QueryClientProvider client={client}>
      <FeedbackProvider>
        <MemoryRouter>
          <ConversationsPage />
        </MemoryRouter>
      </FeedbackProvider>
    </QueryClientProvider>,
  );
}
const signup = { appId: 'a', configId: 'c', version: 'v1' };

it('sem nenhum número, mostra os dois cartões e cada um abre a própria conexão', async () => {
  openWithoutNumbers({ limit: 2, used: 0, signup, items: [] });
  expect(
    await screen.findByRole('heading', { level: 1, name: 'Conecte o WhatsApp do escritório' }),
  ).toBeTruthy();
  // Só a coexistência usa o ícone com o "+".
  expect([...document.querySelectorAll('img')].map((img) => img.getAttribute('src'))).toEqual([
    '/brand/integrations/whatsapp.svg',
    '/brand/integrations/whatsapp-coexistence.svg',
  ]);
  fireEvent.click(screen.getByRole('button', { name: 'Conectar WhatsApp Cloud API' }));
  const cloud = await screen.findByRole('dialog', { name: 'WhatsApp Cloud API' });
  // A primeira etapa apresenta a conexão; a segunda traz os passos da Meta e volta para ela.
  expect(within(cloud).getByText('Indicado para')).toBeTruthy();
  expect(within(cloud).getByText('Etapa 1 de 2')).toBeTruthy();
  fireEvent.click(within(cloud).getByRole('button', { name: 'Continuar' }));
  expect(within(cloud).getByText(/não pode estar em uso/)).toBeTruthy();
  fireEvent.click(within(cloud).getByRole('button', { name: 'Voltar' }));
  fireEvent.click(within(cloud).getByRole('button', { name: 'Cancelar' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Conectar WhatsApp Business App Coex' }));
  const phone = await screen.findByRole('dialog', { name: 'WhatsApp Business App Coex' });
  fireEvent.click(within(phone).getByRole('button', { name: 'Continuar' }));
  expect(within(phone).getByText('3. Leia o código')).toBeTruthy();
});

it('com um plano sem números, os cartões aparecem desligados e levam aos planos', async () => {
  openWithoutNumbers({ limit: 0, used: 0, signup, items: [] });
  const button = await screen.findByRole('button', { name: 'Conectar WhatsApp Cloud API' });
  expect((button as HTMLButtonElement).disabled || button.getAttribute('aria-disabled') === 'true').toBe(
    true,
  );
  expect(screen.getByRole('link', { name: 'Ver planos' }).getAttribute('href')).toBe('/app/plan');
});
