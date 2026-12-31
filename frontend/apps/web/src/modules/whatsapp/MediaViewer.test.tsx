import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { FeedbackProvider } from '@orvya/ui';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { api } from '@/lib/api';
import type { Message } from './api';
import { MediaViewer } from './MediaViewer';

const photo = (id: string, extra: Partial<Message> = {}): Message => ({
  id,
  clientId: null,
  direction: 'IN',
  origin: 'CUSTOMER',
  type: 'image',
  body: `Legenda ${id}`,
  payload: null,
  media: { status: 'READY', mime: 'image/jpeg', name: null, size: 10 },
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
const arrayBuffer = vi.fn();

beforeEach(() => {
  URL.createObjectURL = vi.fn(() => 'blob:foto');
  URL.revokeObjectURL = vi.fn();
  Element.prototype.scrollIntoView = vi.fn();
  // O jsdom não implementa `arrayBuffer` nos arquivos.
  const blob = Object.assign(new Blob(['x']), { slice: () => ({ arrayBuffer }) });
  arrayBuffer.mockReset().mockResolvedValue(new Uint8Array([0x50, 0x4b]).buffer);
  vi.spyOn(api, 'file').mockResolvedValue({ blob, name: 'foto.jpg' } as never);
});
afterEach(() => {
  cleanup();
  clients.splice(0).forEach((client) => client.clear());
  vi.restoreAllMocks();
});

function setup(messages: Message[], openId: string) {
  const client = new QueryClient();
  clients.push(client);
  const props = { onClose: vi.fn(), onShow: vi.fn(), onReply: vi.fn(), onForward: vi.fn() };
  render(
    <QueryClientProvider client={client}>
      <FeedbackProvider>
        <MediaViewer
          messages={messages}
          openId={openId}
          conversation={{ id: 'c1', contact: null, profileName: 'Ana' }}
          contactName="Ana"
          {...props}
        />
      </FeedbackProvider>
    </QueryClientProvider>,
  );
  return props;
}

it('passa pelas fotos da conversa com as setas e as miniaturas', async () => {
  setup([photo('a'), photo('texto', { type: 'text', media: null }), photo('b'), photo('c')], 'b');
  expect(await screen.findByRole('img', { name: 'Legenda b' })).toBeTruthy();
  const strip = screen.getByRole('list', { name: 'Fotos e vídeos da conversa' });
  expect(within(strip).getAllByRole('button')).toHaveLength(3);
  fireEvent.keyDown(window, { key: 'ArrowRight' });
  expect(await screen.findByRole('img', { name: 'Legenda c' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Próxima' }).hasAttribute('disabled')).toBe(true);
  fireEvent.click(within(strip).getAllByRole('button')[0]);
  expect(await screen.findByRole('img', { name: 'Legenda a' })).toBeTruthy();
});

it('o clique fora da foto volta à conversa; na foto e na legenda, não', async () => {
  const { onClose } = setup([photo('a')], 'a');
  const picture = await screen.findByRole('img', { name: 'Legenda a' });
  fireEvent.click(picture);
  fireEvent.click(screen.getByText('Legenda a'));
  expect(onClose).not.toHaveBeenCalled();
  fireEvent.click(picture.parentElement!);
  expect(onClose).toHaveBeenCalledOnce();
});

it('o que não tem prévia oferece baixar, sem miniaturas', async () => {
  const media = { status: 'READY' as const, mime: 'application/zip', name: 'provas.zip', size: 10 };
  const { onReply } = setup([photo('a'), photo('d', { type: 'document', media })], 'd');
  expect(await screen.findByText('Prévia indisponível')).toBeTruthy();
  expect(screen.queryByRole('list', { name: 'Fotos e vídeos da conversa' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Responder' }));
  expect(onReply).toHaveBeenCalledWith(expect.objectContaining({ id: 'd' }));
});

it('o arquivo que não dá para ler também oferece baixar, em vez de carregar para sempre', async () => {
  arrayBuffer.mockRejectedValue(new Error('ilegível'));
  const media = { status: 'READY' as const, mime: 'application/pdf', name: 'a.pdf', size: 10 };
  setup([photo('d', { type: 'document', media })], 'd');
  expect(await screen.findByText('Prévia indisponível')).toBeTruthy();
});
