import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { FeedbackProvider } from '@orvya/ui';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { api } from '@/lib/api';
import type { ConversationDetail, QuickReply } from './api';
import { Composer } from './Composer';
import { setDraft } from './drafts';

const conversation: ConversationDetail = {
  id: 'conv1',
  connectionId: 'n1',
  phone: '(11) 98765-4321',
  profileName: 'Ana',
  name: 'Ana',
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
};
const reply = (id: string, shortcut: string, body: string): QuickReply => ({
  id,
  shortcut,
  name: shortcut,
  body,
  attachment: null,
  canEdit: false,
  updatedAt: '2026-12-28T12:00:00Z',
});
const REPLIES = [
  reply('r1', 'bomdia', 'Bom dia, {{cliente.nome}}!'),
  reply('r2', 'endereco', 'Rua A, 10'),
  reply('r3', 'processo', 'Seu processo é o {{processo.numero}}.'),
];
const clients: QueryClient[] = [];

beforeEach(() => {
  // O jsdom não rola a tela.
  Element.prototype.scrollIntoView = vi.fn();
  vi.spyOn(api, 'get').mockResolvedValue(REPLIES as never);
});
afterEach(() => {
  cleanup();
  setDraft('conv1', '');
  clients.splice(0).forEach((client) => client.clear());
  vi.restoreAllMocks();
});

async function setup() {
  const post = vi
    .spyOn(api, 'post')
    .mockImplementation((async (path: string, body: { body?: string }) =>
      path.endsWith('/fill')
        ? { body: body.body!.replace('{{cliente.nome}}', 'Ana') }
        : { id: 'm1', clientId: 'x', sentAt: '2026-12-28T12:00:00Z' }) as never);
  const onManageReplies = vi.fn();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  clients.push(client);
  render(
    <QueryClientProvider client={client}>
      <FeedbackProvider>
        <Composer
          conversation={conversation}
          replyTo={null}
          onReplyDone={vi.fn()}
          canSuggest={false}
          onTemplate={vi.fn()}
          onManageReplies={onManageReplies}
        />
      </FeedbackProvider>
    </QueryClientProvider>,
  );
  const box = screen.getByLabelText('Mensagem') as HTMLTextAreaElement;
  await act(async () => {});
  const type = (value: string) => {
    fireEvent.change(box, { target: { value, selectionStart: value.length, selectionEnd: value.length } });
  };
  const sent = () => post.mock.calls.filter(([path]) => String(path).endsWith('/messages'));
  return { box, type, post, sent, onManageReplies };
}

it('a barra abre a lista, filtra, e Enter preenche sem enviar', async () => {
  const { box, type, sent } = await setup();
  type('/');
  expect(await screen.findAllByRole('option')).toHaveLength(3);
  type('/bom');
  expect(screen.getAllByRole('option')).toHaveLength(1);
  fireEvent.keyDown(box, { key: 'Enter' });
  await waitFor(() => expect(box.value).toBe('Bom dia, Ana!'));
  expect(screen.queryByRole('option')).toBeNull();
  expect(sent()).toHaveLength(0);
});

it('as setas escolhem e Escape fecha sem reabrir na mesma barra', async () => {
  const { box, type } = await setup();
  type('/');
  await screen.findAllByRole('option');
  fireEvent.keyDown(box, { key: 'ArrowDown' });
  expect(screen.getAllByRole('option')[1].getAttribute('aria-selected')).toBe('true');
  fireEvent.keyDown(box, { key: 'Escape' });
  expect(screen.queryByRole('option')).toBeNull();
  type('/e');
  expect(screen.queryByRole('option')).toBeNull();
});

it('data e endereço não abrem a lista', async () => {
  const { type } = await setup();
  type('Audiência em 12/03');
  expect(screen.queryByRole('listbox')).toBeNull();
});

it('variável sem dado segura o envio', async () => {
  const { box, type, sent } = await setup();
  type('/processo');
  await screen.findAllByRole('option');
  fireEvent.keyDown(box, { key: 'Tab' });
  await waitFor(() => expect(box.value).toContain('{{processo.numero}}'));
  fireEvent.keyDown(box, { key: 'Enter' });
  await act(async () => {});
  expect(sent()).toHaveLength(0);
  expect(box.value).toContain('{{processo.numero}}');
});

it('sem resultado, oferece criar com o atalho digitado', async () => {
  const { type, onManageReplies } = await setup();
  type('/honorarios');
  fireEvent.click(await screen.findByRole('button', { name: 'Criar /honorarios' }));
  expect(onManageReplies).toHaveBeenCalledWith({ create: 'honorarios' });
});

it('envia o texto uma vez e limpa a caixa', async () => {
  const { box, type, sent } = await setup();
  type('Olá, Ana');
  fireEvent.keyDown(box, { key: 'Enter' });
  await waitFor(() => expect(sent()).toHaveLength(1));
  expect(sent()[0][1]).toMatchObject({ body: 'Olá, Ana', clientId: expect.any(String) });
  await waitFor(() => expect(box.value).toBe(''));
});
