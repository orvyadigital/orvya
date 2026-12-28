import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { FeedbackProvider } from '@orvya/ui';
import { afterEach, expect, it, vi } from 'vitest';
import { api } from '@/lib/api';
import type { Message, Summary } from './api';
import { ForwardModal } from './ForwardModal';

const summary = {
  connections: [{ id: 'n1', name: 'Recepção', status: 'ACTIVE', suspended: false, needsPin: false }],
} as unknown as Summary;
const conversation = (id: string, name: string, open: boolean) => ({
  id,
  connectionId: 'n1',
  phone: null,
  profileName: name,
  name,
  contact: null,
  windowEndsAt: open ? new Date(Date.now() + 3_600_000).toISOString() : null,
  blocked: false,
  lists: [],
  pinned: false,
  favorite: false,
  muted: false,
  markedUnread: false,
});
const message = { id: 'm1', type: 'text', body: 'Segue', media: null, revoked: false } as unknown as Message;
const clients: QueryClient[] = [];

afterEach(() => {
  cleanup();
  clients.splice(0).forEach((client) => client.clear());
  vi.restoreAllMocks();
});

it('encaminha para quem está na janela de 24 horas e abre a conversa quando é uma só', async () => {
  vi.spyOn(api, 'get').mockResolvedValue({
    items: [conversation('c1', 'Ana', true), conversation('c2', 'Bia', false)],
    nextCursor: null,
  } as never);
  const post = vi.spyOn(api, 'post').mockResolvedValue({ id: 'm2', status: 'SENT' } as never);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  clients.push(client);
  const onSent = vi.fn();
  render(
    <QueryClientProvider client={client}>
      <FeedbackProvider>
        <ForwardModal messages={[message]} summary={summary} onClose={vi.fn()} onSent={onSent} />
      </FeedbackProvider>
    </QueryClientProvider>,
  );
  const ana = await screen.findByRole('checkbox', { name: 'Ana' });
  expect((screen.getByRole('checkbox', { name: 'Bia' }) as HTMLButtonElement).disabled).toBe(true);
  expect(screen.queryByRole('button', { name: 'Encaminhar' })).toBeNull();
  fireEvent.click(ana);
  fireEvent.click(screen.getByRole('button', { name: 'Encaminhar' }));
  await waitFor(() =>
    expect(post).toHaveBeenCalledWith(
      '/whatsapp/conversations/c1/forward',
      expect.objectContaining({ messageId: 'm1' }),
    ),
  );
  expect(onSent).toHaveBeenCalledWith('c1');
});
