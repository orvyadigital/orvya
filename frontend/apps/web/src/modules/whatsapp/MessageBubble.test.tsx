import type { ComponentProps, ComponentType } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { FeedbackProvider } from '@orvya/ui';
import { afterEach, expect, it, vi } from 'vitest';
import { api } from '@/lib/api';
import { flatten, useMessagesOf, type Message } from './api';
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

type Props = ComponentProps<typeof MessageBubble>;

/** Como na conversa: a mensagem vem do que a tela guarda, que a reação muda antes da resposta. */
function Stored(props: Props) {
  const [stored] = flatten(useMessagesOf('c1').data);
  return stored ? <MessageBubble {...props} message={stored} /> : null;
}

function setup(m: Message, extra: Partial<Props> = {}, Bubble: ComponentType<Props> = MessageBubble) {
  const client = new QueryClient();
  clients.push(client);
  const onContextMenu = vi.fn();
  const { container } = render(
    <QueryClientProvider client={client}>
      <FeedbackProvider>
        <Bubble
          message={m}
          conversationId="c1"
          contact={{ id: 'c1', contact: null, profileName: 'Ana' }}
          contactName="Ana"
          first
          transcription={false}
          secrecy={false}
          canReact
          onView={vi.fn()}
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

it('a reação recusada sai do balão, que já a mostrava', async () => {
  let refuse = () => {};
  vi.spyOn(api, 'post').mockReturnValue(
    new Promise<never>((_, reject) => {
      refuse = () => reject(new TypeError('Failed to fetch'));
    }),
  );
  vi.spyOn(api, 'get').mockResolvedValue({ items: [message()], hasMore: false } as never);
  setup(message(), {}, Stored);
  fireEvent.click(await screen.findByRole('button', { name: 'Reagir' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Coração' }));
  expect(await screen.findByRole('button', { name: /^Reações/ })).toBeTruthy();
  refuse();
  await waitFor(() => expect(screen.queryByRole('button', { name: /^Reações/ })).toBeNull());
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

it('a mensagem recusada tem o botão de enviar de novo', () => {
  const onResend = vi.fn();
  const failed = message({ direction: 'OUT', origin: 'OFFICE', status: 'FAILED', error: 'Tente de novo.' });
  setup(failed, { onResend });
  fireEvent.click(screen.getByRole('button', { name: 'Enviar de novo' }));
  expect(onResend).toHaveBeenCalledOnce();
  cleanup();
  setup(failed);
  expect(screen.queryByRole('button', { name: 'Enviar de novo' })).toBeNull();
});

it('o sinal do balão leva a situação da mensagem, que dá o tom de cinza', () => {
  for (const status of ['SENT', 'DELIVERED', 'READ'] as const) {
    const { container } = setup(message({ direction: 'OUT', origin: 'OFFICE', status }));
    expect(container.querySelector('.wa-meta [data-status]')?.getAttribute('data-status')).toBe(status);
    cleanup();
  }
});

it('a mensagem enviada não diz quem da equipe enviou nem que foi pelo celular', () => {
  const { row } = setup(message({ direction: 'OUT', origin: 'OFFICE', sentBy: 'Bruno', status: 'SENT' }));
  expect(screen.queryByText('Bruno')).toBeNull();
  expect(row.querySelector('.wa-from')).toBeNull();
  cleanup();
  const phone = setup(message({ direction: 'OUT', origin: 'PHONE', status: 'SENT' })).row;
  expect(screen.queryByText('Pelo celular')).toBeNull();
  expect(phone.querySelector('.wa-from')).toBeNull();
});

it('a resposta mostra quem escreveu, a legenda e a miniatura da foto citada', async () => {
  URL.createObjectURL = vi.fn(() => 'blob:foto');
  URL.revokeObjectURL = vi.fn();
  const file = vi.spyOn(api, 'file').mockResolvedValue({ blob: new Blob(['x']), name: 'foto.jpg' } as never);
  const replyTo = {
    id: 'm0',
    direction: 'OUT' as const,
    preview: 'Foto: O recibo',
    type: 'image',
    text: 'O recibo',
    mediaReady: true,
  };
  const { container } = setup(message({ replyTo }));
  const quote = container.querySelector('.wa-quote')!;
  expect(quote.textContent).toBe('EscritórioO recibo');
  expect(quote.querySelector('.wa-quote-author')!.getAttribute('data-side')).toBe('out');
  await waitFor(() => expect(quote.querySelector('img')).toBeTruthy());
  expect(file.mock.calls[0][0]).toBe('/whatsapp/messages/m0/media');
});

it('a resposta de uma API anterior usa o texto pronto, e a mensagem apagada não pede a foto', () => {
  const file = vi.spyOn(api, 'file');
  const { container } = setup(message({ replyTo: { id: 'm0', direction: 'IN', preview: 'Áudio' } }));
  expect(container.querySelector('.wa-quote')!.textContent).toBe('AnaÁudio');
  expect(container.querySelector('.wa-quote-author')!.getAttribute('data-side')).toBe('in');
  cleanup();
  const gone = { id: 'm0', direction: 'IN' as const, preview: 'Mensagem apagada', type: 'revoked' };
  const again = setup(message({ replyTo: { ...gone, text: null, mediaReady: false } }));
  expect(again.container.querySelector('.wa-quote')!.textContent).toBe('AnaMensagem apagada');
  expect(file).not.toHaveBeenCalled();
});

it('o documento mostra o tipo e o tamanho e abre no visualizador; a planilha é baixada', async () => {
  // O jsdom não desenha o PDF: fica o cartão, sem a prévia da página.
  vi.spyOn(api, 'file').mockReturnValue(new Promise(() => {}) as never);
  const media = { status: 'READY' as const, mime: 'application/pdf', name: 'contrato.pdf', size: 370_000 };
  const onView = vi.fn();
  const { container } = setup(message({ type: 'document', body: null, media }), { onView });
  expect(container.querySelector('.wa-file')!.textContent).toContain('contrato.pdf');
  expect(container.querySelector('.wa-file-details')!.textContent).toBe('PDF • 361 KB');
  fireEvent.click(screen.getByRole('button', { name: 'Abrir contrato.pdf' }));
  expect(onView).toHaveBeenCalledWith(expect.objectContaining({ id: 'm1' }));
  cleanup();

  const download = vi.spyOn(api, 'download').mockResolvedValue(undefined as never);
  const sheet = { ...media, mime: 'application/vnd.ms-excel', name: 'contas.xls' };
  setup(message({ type: 'document', body: null, media: sheet }), { onView });
  fireEvent.click(screen.getByRole('button', { name: 'Baixar contas.xls' }));
  await waitFor(() => expect(download).toHaveBeenCalledOnce());
  expect(onView).toHaveBeenCalledOnce();
});

it('a cápsula do balão responde, encaminha e copia; sem texto, não há o que copiar', () => {
  vi.spyOn(api, 'file').mockReturnValue(new Promise(() => {}) as never);
  const media = { status: 'READY' as const, mime: 'image/jpeg', name: null, size: 10 };
  const onForward = vi.fn();
  const onReply = vi.fn();
  setup(message({ type: 'image', body: null, media }), { onForward, onReply });
  expect(screen.getByRole('button', { name: 'Opções da mensagem' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Copiar o texto' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Responder à mensagem' }));
  expect(onReply).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole('button', { name: 'Encaminhar' }));
  expect(onForward).toHaveBeenCalledOnce();
  cleanup();
  setup(message(), { onForward: undefined });
  expect(screen.getByRole('button', { name: 'Copiar o texto' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Encaminhar' })).toBeNull();
});

it('a mensagem vira tarefa com o texto dela, inclusive o do áudio transcrito', () => {
  const onCreateTask = vi.fn();
  const { container, onContextMenu } = setup(
    message({ type: 'voice', body: null, transcript: 'Pode me ligar amanhã?' }),
    { onCreateTask },
  );
  fireEvent.contextMenu(container.querySelector('.wa-bubble') ?? container.querySelector('.wa-row')!);
  const items = onContextMenu.mock.calls[0]?.[2]() as { label?: string; onClick?: () => void }[];
  items.find((item) => item.label === 'Criar tarefa')?.onClick?.();
  expect(onCreateTask).toHaveBeenCalledWith('Pode me ligar amanhã?');
});

it('no grupo, mostra quem escreveu, o telefone de quem não está salvo e a menção em destaque', () => {
  const { container } = setup(
    message({
      author: '~Bruno',
      authorId: '1003@lid',
      authorPhone: '(11) 91234-5678',
      body: 'Oi, @Ana Maria',
      mentions: ['@Ana Maria'],
    }),
    { contact: { id: 'g1', contact: null, profileName: 'Família Silva', isGroup: true } },
  );
  expect(container.querySelector('.wa-from')!.textContent).toBe('~Bruno(11) 91234-5678');
  expect(container.querySelector('.wa-author')).toBeTruthy();
  expect(container.querySelector('.wa-mention')!.textContent).toBe('@Ana Maria');
});

it('no grupo, a reação abre a lista de quem reagiu', async () => {
  setup(
    message({
      reactions: { in: '👍', out: '🙏' },
      reactors: [
        { emoji: '🙏', name: 'Você', me: true },
        { emoji: '👍', name: 'Ana', me: false },
      ],
    }),
    { contact: { id: 'g1', contact: null, profileName: 'Família Silva', isGroup: true } },
  );
  fireEvent.click(screen.getByRole('button', { name: 'Reações: Você 🙏, Ana 👍' }));
  expect(await screen.findByText('2 reações')).toBeTruthy();
  expect(screen.getByRole('button', { name: /Clique para remover/ })).toBeTruthy();
});
