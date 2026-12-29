import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { FeedbackProvider } from '@orvya/ui';
import { afterEach, expect, it, vi } from 'vitest';
import { api } from '@/lib/api';
import type { ConversationDetail, Summary } from './api';
import ConversationsPage from './ConversationsPage';

vi.mock('@/lib/auth', () => ({
  ME_KEY: ['auth', 'me'],
  useMe: () => ({ user: { id: 'owner' }, features: { whatsapp: true } }),
  usePerms: () => ({ can: () => true, canCreateActivity: () => true, readOnly: false }),
}));
vi.mock('@/app/quickAdd', () => ({ useQuickAdd: () => vi.fn() }));
// As mensagens e a caixa têm os próprios testes.
vi.mock('./Thread', () => ({ Thread: () => null }));
// A janela da Meta não abre no teste.
vi.mock('./embeddedSignup', () => ({ loadSdk: async () => ({}), openSignup: vi.fn() }));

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

function open(id: string) {
  vi.spyOn(api, 'get').mockImplementation((async (path: string) => {
    if (path === '/whatsapp/summary') return summary;
    if (path === '/whatsapp/conversations') return { items: CONVERSATIONS, nextCursor: null };
    return CONVERSATIONS.find((c) => path === `/whatsapp/conversations/${c.id}`) ?? [];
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

it('os dados do contato começam recolhidos, abrem pelo nome e fecham no X', async () => {
  open('c1');
  const name = await screen.findByRole('button', { name: 'Maria da Silva' });
  expect(panel()).toBeNull();
  expect(name.getAttribute('aria-expanded')).toBe('false');

  fireEvent.click(name);
  expect(panel()).not.toBeNull();
  expect(name.getAttribute('aria-expanded')).toBe('true');

  fireEvent.click(within(panel()!).getByRole('button', { name: 'Fechar dados do contato' }));
  expect(panel()).toBeNull();
  expect(document.activeElement).toBe(name);
});

it('trocar de conversa recolhe o painel', async () => {
  open('c1');
  fireEvent.click(await screen.findByRole('button', { name: 'Maria da Silva' }));
  expect(panel()).not.toBeNull();
  const list = screen.getByRole('complementary', { name: 'Lista de conversas' });
  fireEvent.click(await within(list).findByRole('link', { name: /Ana/ }));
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

it('o botão direito e a seta abrem o mesmo menu da conversa', async () => {
  open('c1');
  fireEvent.contextMenu(await row(/Ana/));
  // Sem mensagem nas últimas 24 horas não há como bloquear; sem mensagem nenhuma, nada a limpar.
  const expected = [
    'Arquivar conversa',
    'Silenciar notificações',
    'Fixar conversa',
    'Marcar como não lida',
    'Adicionar aos favoritos',
    'Adicionar à lista',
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
  expect(del).not.toHaveBeenCalled();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Apagar conversa' }));
  await waitFor(() => expect(del).toHaveBeenCalledWith('/whatsapp/conversations/c2'));
});

it('a lista escolhida vira filtro', async () => {
  open('c1');
  fireEvent.click(await screen.findByRole('button', { name: 'Urgentes' }));
  await waitFor(() =>
    expect(api.get).toHaveBeenCalledWith(
      '/whatsapp/conversations',
      expect.objectContaining({ box: 'ALL', tagId: 't1' }),
      expect.anything(),
    ),
  );
});

it('as notificações abrem no lugar da lista, com os padrões do WhatsApp', async () => {
  open('c1');
  fireEvent.click(await screen.findByRole('button', { name: 'Menu das conversas' }));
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

it('o cabeçalho da conversa não tem mais o menu de modelo e respostas rápidas', async () => {
  open('c1');
  await screen.findByRole('button', { name: 'Maria da Silva' });
  expect(screen.queryByRole('button', { name: 'Mais opções' })).toBeNull();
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
  expect(screen.getByText('Só no Orvya')).toBeTruthy();
  expect(screen.getByText('Celular + Orvya')).toBeTruthy();
  // Só a coexistência usa o ícone com o "+".
  expect([...document.querySelectorAll('img')].map((img) => img.getAttribute('src'))).toEqual([
    '/brand/integrations/whatsapp.svg',
    '/brand/integrations/whatsapp-coexistence.svg',
  ]);
  fireEvent.click(screen.getByRole('button', { name: 'Conectar WhatsApp Business API' }));
  const cloud = await screen.findByRole('dialog', { name: 'WhatsApp Business API' });
  expect(within(cloud).getByText(/não pode estar em uso/)).toBeTruthy();
  fireEvent.click(within(cloud).getByRole('button', { name: 'Cancelar' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Conectar WhatsApp Business APP Coexistência' }));
  const phone = await screen.findByRole('dialog', { name: 'WhatsApp Business APP Coexistência' });
  expect(within(phone).getByText(/leia o código/)).toBeTruthy();
});

it('com um plano sem números, os cartões aparecem desligados e levam aos planos', async () => {
  openWithoutNumbers({ limit: 0, used: 0, signup, items: [] });
  const button = await screen.findByRole('button', { name: 'Conectar WhatsApp Business API' });
  expect((button as HTMLButtonElement).disabled || button.getAttribute('aria-disabled') === 'true').toBe(
    true,
  );
  expect(screen.getByRole('link', { name: 'Ver planos' }).getAttribute('href')).toBe('/app/plan');
});

it('os filtros que não cabem ganham uma seta na ponta que tem mais', async () => {
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(300);
  vi.spyOn(Element.prototype, 'scrollWidth', 'get').mockReturnValue(600);
  open('c1');
  const strip = await screen.findByRole('group', { name: 'Conversas' });
  strip.scrollBy = vi.fn();
  expect(screen.queryByRole('button', { name: 'Filtros anteriores' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Mais filtros' }));
  expect(strip.scrollBy).toHaveBeenCalledWith(expect.objectContaining({ left: 210 }));
  strip.scrollLeft = 300;
  fireEvent.scroll(strip);
  expect(screen.getByRole('button', { name: 'Filtros anteriores' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Mais filtros' })).toBeNull();
});
