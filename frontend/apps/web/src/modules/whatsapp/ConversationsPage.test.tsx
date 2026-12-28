import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { FeedbackProvider } from '@orvya/ui';
import { afterEach, expect, it, vi } from 'vitest';
import { api } from '@/lib/api';
import type { ConversationDetail, Summary } from './api';
import ConversationsPage from './ConversationsPage';

vi.mock('@/lib/auth', () => ({
  useMe: () => ({ user: { id: 'owner' }, features: { whatsapp: true } }),
  usePerms: () => ({ can: () => true, canCreateActivity: () => true, readOnly: false }),
}));
vi.mock('@/app/quickAdd', () => ({ useQuickAdd: () => vi.fn() }));
// As mensagens e a caixa têm os próprios testes.
vi.mock('./Thread', () => ({ Thread: () => null }));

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
  transcription: false,
  ai: false,
};
const clients: QueryClient[] = [];

afterEach(() => {
  cleanup();
  clients.splice(0).forEach((client) => client.clear());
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
