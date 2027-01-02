import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { FeedbackProvider } from '@orvya/ui';
import { afterEach, expect, it, vi } from 'vitest';
import { api } from '@/lib/api';
import { keys, type ConversationDetail, type Message, type MessagesPage, type Summary } from './api';
import { Thread } from './Thread';

vi.mock('@/lib/auth', () => ({
  useMe: () => ({ user: { id: 'owner' }, features: { whatsapp: true } }),
  usePerms: () => ({ can: () => true, canCreateActivity: () => true, readOnly: false }),
}));
vi.mock('@/app/quickAdd', () => ({ useQuickAdd: () => vi.fn() }));
// A caixa e a nota têm os próprios testes.
vi.mock('./Composer', () => ({ Composer: () => null }));
vi.mock('./NoteBox', () => ({ NoteBox: () => null }));

const clients: QueryClient[] = [];

afterEach(() => {
  cleanup();
  clients.splice(0).forEach((client) => client.clear());
  vi.restoreAllMocks();
});

const page = (body: string, hasMore: boolean): MessagesPage => ({
  items: [
    {
      id: body,
      direction: 'IN',
      origin: 'CUSTOMER',
      type: 'text',
      body,
      reactions: {},
      status: 'RECEIVED',
      sentAt: '2027-01-02T12:00:00Z',
    } as Message,
  ],
  hasMore,
});
const conversation = {
  id: 'c1',
  connectionId: 'n1',
  name: 'Maria da Silva',
  contact: null,
  unread: 0,
  windowEndsAt: null,
  blocked: false,
  markedUnread: false,
  secrecy: false,
} as ConversationDetail;
const summary = {
  connections: [{ id: 'n1', name: 'Recepção', mode: 'CLOUD', status: 'ACTIVE' }],
  transcription: false,
  ai: false,
} as Summary;

/** A conversa aberta, com uma mensagem na tela; `older` responde à busca das anteriores. */
async function show(older: () => MessagesPage | Promise<MessagesPage>) {
  vi.spyOn(api, 'get').mockImplementation((async (path: string, query?: { before?: string }) => {
    if (!path.endsWith('/messages')) return {};
    return query?.before ? older() : page('Recente', true);
  }) as never);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  clients.push(client);
  render(
    <QueryClientProvider client={client}>
      <FeedbackProvider>
        <Thread
          conversation={conversation}
          summary={summary}
          templates={false}
          onTemplates={vi.fn()}
          mode="reply"
          onMode={vi.fn()}
          records={false}
          onOpen={vi.fn()}
          onManageReplies={vi.fn()}
        />
      </FeedbackProvider>
    </QueryClientProvider>,
  );
  await screen.findByText('Recente');
  return client;
}
const ask = () => fireEvent.click(screen.getByRole('button', { name: 'Mensagens anteriores' }));
const FAILED = 'Não foi possível carregar as mensagens anteriores.';

it('a busca das mensagens anteriores que falha avisa, e o botão tenta de novo', async () => {
  const older = vi.fn<() => MessagesPage>(() => {
    throw new TypeError('Failed to fetch');
  });
  await show(older);
  ask();
  expect(await screen.findByText(FAILED)).toBeTruthy();
  expect(older).toHaveBeenCalledOnce();

  older.mockReturnValue(page('Antiga', false));
  ask();
  expect(await screen.findByText('Antiga')).toBeTruthy();
  expect(screen.queryByText(FAILED)).toBeNull();
});

it('uma atualização da conversa no meio da busca não perde as mensagens anteriores', async () => {
  const older = vi.fn(async () => page('Antiga', false)).mockReturnValueOnce(new Promise(() => {}));
  const client = await show(older);
  ask();
  await waitFor(() => expect(older).toHaveBeenCalledOnce());
  await act(() => client.invalidateQueries({ queryKey: keys.conversation('c1') }));
  expect(await screen.findByText('Antiga')).toBeTruthy();
  expect(older).toHaveBeenCalledTimes(2);
});
