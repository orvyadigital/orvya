import type { ComponentProps } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { FeedbackProvider } from '@orvya/ui';
import { afterEach, expect, it, vi } from 'vitest';
import { api } from '@/lib/api';
import type { Message } from './api';
import { MessageBubble } from './MessageBubble';

const message = (extra: Partial<Message> = {}): Message => ({
  id: 'm1',
  clientId: null,
  direction: 'IN',
  origin: 'CUSTOMER',
  type: 'text',
  body: 'Bom dia',
  payload: null,
  media: null,
  transcript: null,
  transcriptStatus: null,
  replyTo: null,
  reactions: {},
  status: 'RECEIVED',
  error: null,
  sentBy: null,
  sentAt: '2026-12-28T15:00:00Z',
  edited: false,
  revoked: false,
  ...extra,
});
const clients: QueryClient[] = [];

afterEach(() => {
  cleanup();
  clients.splice(0).forEach((client) => client.clear());
  vi.restoreAllMocks();
});

function setup(m: Message, extra: Partial<ComponentProps<typeof MessageBubble>> = {}) {
  const client = new QueryClient();
  clients.push(client);
  const onContextMenu = vi.fn();
  const { container } = render(
    <QueryClientProvider client={client}>
      <FeedbackProvider>
        <MessageBubble
          message={m}
          conversationId="c1"
          contact={{ id: 'c1', contact: null, profileName: 'Ana' }}
          contactName="Ana"
          first
          transcription={false}
          secrecy={false}
          canReact
          onReply={vi.fn()}
          onForward={vi.fn()}
          onContextMenu={onContextMenu}
          {...extra}
        />
      </FeedbackProvider>
    </QueryClientProvider>,
  );
  return { container, onContextMenu, row: container.querySelector('.wa-row')! };
}

it('reage pela barra e tira a reação ao escolher o mesmo emoji', async () => {
  const post = vi.spyOn(api, 'post').mockResolvedValue(message({ reactions: { out: '👍' } }) as never);
  setup(message({ reactions: { out: '👍' } }));
  fireEvent.click(screen.getByRole('button', { name: 'Reagir' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Coração' }));
  await waitFor(() => expect(post).toHaveBeenCalledWith('/whatsapp/messages/m1/reaction', { emoji: '❤️' }));
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Coração' })).toBeNull());

  fireEvent.click(screen.getByRole('button', { name: /^Reações/ }));
  fireEvent.click(await screen.findByRole('button', { name: 'Tirar a reação Joinha' }));
  await waitFor(() => expect(post).toHaveBeenLastCalledWith('/whatsapp/messages/m1/reaction', { emoji: '' }));
});

it('o botão direito abre as opções, com responder, reagir e encaminhar', () => {
  const { container, onContextMenu } = setup(message());
  fireEvent.contextMenu(container.querySelector('.wa-bubble')!);
  const items = onContextMenu.mock.calls[0][2]() as { label: string; hidden?: boolean }[];
  expect(items.filter((i) => !i.hidden).map((i) => i.label)).toEqual([
    'Responder',
    'Reagir',
    'Copiar texto',
    'Encaminhar',
  ]);
});

it('dois cliques ao lado do balão respondem; no texto, não', () => {
  const onReply = vi.fn();
  const { row } = setup(message(), { onReply });
  fireEvent.doubleClick(screen.getByText('Bom dia'));
  expect(onReply).not.toHaveBeenCalled();
  fireEvent.doubleClick(row);
  expect(onReply).toHaveBeenCalledOnce();
});

it('mensagem de voz ouvida e mensagem apagada não quebram a tela', () => {
  setup(message({ direction: 'OUT', origin: 'OFFICE', sentBy: 'Bruno', status: 'PLAYED' }));
  expect(screen.getAllByText('Ouvida').length).toBeGreaterThan(0);
  cleanup();
  setup(message({ revoked: true, body: null }));
  expect(screen.getByText('Mensagem apagada')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Reagir' })).toBeNull();
});
