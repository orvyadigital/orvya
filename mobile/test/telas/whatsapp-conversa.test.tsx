import { router, Stack, type Href } from 'expo-router';
import type { ComponentType } from 'react';
import { FlatList, Platform } from 'react-native';
import { answer, ATTENDANT, group, message, opened, openedGroup, summary, thread } from '../dados/whatsapp';
import { act, fireEvent, openScreen, screen, server, waitFor } from '../telas';
import { ConversationScreen } from '@/features/whatsapp/ConversationScreen';
import { getDraft, getDraftReply, setDraft } from '@/features/whatsapp/drafts';
import { MessageInfoScreen } from '@/features/whatsapp/MessageInfoScreen';
import type { ConversationDetail, Message, QuickReply } from '@/features/whatsapp/types';

// O dublê do pacote devolve um identificador vazio, e aqui cada mensagem precisa do seu.
jest.mock('expo-crypto', () => ({
  ...jest.requireActual('expo-crypto'),
  randomUUID: () => jest.requireActual<typeof import('crypto')>('crypto').randomUUID(),
}));

const open = (
  conversation: ConversationDetail,
  messages: Message[] = [message('m1')],
  answers: Record<string, unknown> = {},
) =>
  openScreen(
    `/conversas/${conversation.id}`,
    { _layout: Stack as ComponentType, 'conversas/[id]/index': ConversationScreen },
    {
      'GET /whatsapp/summary': summary(),
      'GET /whatsapp/conversations/:id': conversation,
      'GET /whatsapp/conversations/:id/messages': thread(...messages),
      'GET /whatsapp/conversations/:id/group': group(),
      'GET /quick-replies': [],
      'POST /whatsapp/conversations/:id/messages': answer('novo'),
      ...answers,
    },
    { me: ATTENDANT, others: ['conversas/[id]/contato', 'conversas/[id]/mensagem'] },
  );
const box = () => screen.findByLabelText('Mensagem');
const press = async (name: string | RegExp) => fireEvent.press(await screen.findByRole('button', { name }));
const body = () => server.sent('POST /whatsapp/conversations/g1/messages').at(-1)!.body;

describe('caixa', () => {
  test('a câmera e o microfone dão lugar ao enviar quando há texto', async () => {
    await open(opened());
    await box();
    expect(screen.getByRole('button', { name: 'Câmera' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Enviar' })).toBeNull();
    await fireEvent.changeText(await box(), 'Bom dia, Marina');
    expect(screen.queryByRole('button', { name: 'Câmera' })).toBeNull();
    await press('Enviar');
    await waitFor(() => expect(server.sent('POST /whatsapp/conversations/w1/messages')).toHaveLength(1));
    expect(server.sent('POST /whatsapp/conversations/w1/messages')[0].body).toMatchObject({
      body: 'Bom dia, Marina',
    });
  });

  test('o texto enviado em outra tela da mesma conversa sai também desta caixa', async () => {
    await open(opened());
    await fireEvent.changeText(await box(), 'Bom dia, Marina');
    await act(async () => setDraft('w1', ''));
    expect((await box()).props.value).toBe('');
    expect(screen.queryByRole('button', { name: 'Enviar' })).toBeNull();
  });

  test('de duas mudanças seguidas em outra tela, fica a última', async () => {
    await open(opened());
    await box();
    await act(async () => {
      setDraft('w1', 'Bom dia, Marina');
      setDraft('w1', '');
    });
    expect((await box()).props.value).toBe('');
    expect(getDraft('w1')).toBe('');
  });

  test('o anexo da resposta rápida espera na caixa de quem sai e volta, e vai com o texto', async () => {
    const reply: QuickReply = {
      id: 'r1',
      shortcut: 'procuracao',
      name: 'procuracao',
      body: 'Segue a procuração.',
      attachment: { name: 'procuracao.pdf', mime: 'application/pdf', type: 'document', size: 1000 },
      canEdit: true,
      updatedAt: '2026-12-22T14:00:00.000Z',
    };
    await open(opened(), undefined, { 'GET /quick-replies': [reply] });
    await fireEvent.changeText(await box(), '/pro');
    await press(/^procuracao: /);
    expect(await screen.findByText('procuracao.pdf')).toBeTruthy();
    await act(async () => router.replace('/conversas/w1/contato' as Href));
    expect(screen.queryByText('procuracao.pdf')).toBeNull();
    await act(async () => router.replace('/conversas/w1' as Href));
    expect(await screen.findByText('procuracao.pdf')).toBeTruthy();
    await press('Enviar');
    await waitFor(() => expect(server.sent('POST /whatsapp/conversations/w1/messages')).toHaveLength(1));
    expect(server.sent('POST /whatsapp/conversations/w1/messages')[0].body).toMatchObject({
      body: 'Segue a procuração.',
      quickReplyId: 'r1',
    });
    expect(getDraftReply('w1')).toBeNull();
  });

  test('o "+" abre as opções no lugar do teclado e vira o próprio teclado; não há figurinhas', async () => {
    await open(opened());
    await press('Anexar e mais opções');
    expect(await screen.findByTestId('painel-anexos')).toBeTruthy();
    for (const name of ['Fotos e vídeos', 'Arquivo', 'Documento do Orvya', 'Emojis', 'Respostas rápidas'])
      expect(screen.getByRole('button', { name })).toBeTruthy();
    expect(screen.queryByText(/figurinha/i)).toBeNull();
    // Por QR Code não há modelos, e sem o Orvya IA não há sugestão.
    expect(screen.queryByRole('button', { name: 'Enviar modelo' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Sugerir resposta' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Voltar ao teclado' })).toBeTruthy();
  });

  test('na conta oficial, o "+" traz também o modelo e a sugestão do Orvya IA', async () => {
    const [number] = summary().connections;
    const windowEndsAt = new Date(Date.now() + 20 * 3_600_000).toISOString();
    await open(opened({ windowEndsAt }), undefined, {
      'GET /whatsapp/summary': summary({
        ai: true,
        connections: [{ ...number, mode: 'CLOUD', aiMode: 'SUGGEST', groups: false }],
      }),
    });
    await press('Anexar e mais opções');
    expect(await screen.findByRole('button', { name: 'Enviar modelo' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Sugerir resposta' })).toBeTruthy();
  });
});

describe('rolagem', () => {
  const scroll = (y: number, top: number) =>
    fireEvent.scroll(screen.getByTestId('mensagens'), {
      nativeEvent: {
        contentOffset: { x: 0, y },
        contentInset: { top, left: 0, bottom: 0, right: 0 },
        contentSize: { width: 393, height: 3000 },
        layoutMeasurement: { width: 393, height: 700 },
      },
    });

  test('com o teclado aberto, enviar leva ao fim de verdade', async () => {
    const to = jest.spyOn(FlatList.prototype, 'scrollToOffset');
    await open(opened());
    await fireEvent.changeText(await box(), 'Bom dia, Marina');
    await scroll(-300, 300);
    to.mockClear();
    await press('Enviar');
    await waitFor(() => expect(to).toHaveBeenCalled());
    // No iPhone, o fim fica 300 pontos abaixo do zero, e o aparelho para nele. No Android, ele é sempre o zero.
    for (const [{ offset }] of to.mock.calls) {
      if (Platform.OS === 'ios') expect(offset).toBeLessThan(-300);
      else expect(offset).toBe(0);
    }
    to.mockRestore();
  });

  test('a lista não vai sozinha ao zero, e o botão de descer conta do fim que o teclado empurrou', async () => {
    await open(opened());
    await box();
    expect(screen.getByTestId('mensagens').props.maintainVisibleContentPosition).toEqual({
      minIndexForVisible: 0,
    });
    await scroll(-300, 300);
    expect(screen.queryByRole('button', { name: 'Ir para o fim da conversa' })).toBeNull();
    await scroll(0, 300);
    expect(screen.getByRole('button', { name: 'Ir para o fim da conversa' })).toBeTruthy();
  });
});

describe('topo', () => {
  test('a dica some depois de alguns segundos', async () => {
    await open(openedGroup());
    expect(await screen.findByText('clique para mostrar os dados do grupo')).toBeTruthy();
    expect(await screen.findByText('Ana, ~Bruno, Você')).toBeTruthy();
    expect(screen.queryByText('clique para mostrar os dados do grupo')).toBeNull();
    await press('Obra da Rua Um. Dados do grupo');
    expect(screen).toHavePathname('/conversas/g1/contato');
  });
});

describe('grupo', () => {
  test('pede os avisos e os mostra no meio, com o nome e o telefone de quem não está salvo', async () => {
    await open(openedGroup(), [
      message('a1', {
        type: 'notice',
        direction: 'NONE',
        origin: 'SYSTEM',
        body: null,
        notice: 'Ana entrou',
      }),
      message('m1', { author: '~Bruno', authorId: 'p2', authorPhone: '(11) 90000-0003' }),
    ]);
    expect(await screen.findByText('Ana entrou')).toBeTruthy();
    expect(screen.getByText('~Bruno', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.getByText('(11) 90000-0003', { includeHiddenElements: true })).toBeTruthy();
    expect(server.sent('GET /whatsapp/conversations/g1/messages')[0].query.get('notices')).toBe('1');
  });

  test('a @ abre os membros, e o envio diz quem foi marcado', async () => {
    await open(openedGroup());
    await fireEvent.changeText(await box(), 'Oi, @an');
    await press('Marcar Ana');
    expect((await box()).props.value).toBe('Oi, @Ana ');
    await fireEvent.changeText(await box(), 'Oi, @Ana e @');
    await press('Marcar todos do grupo');
    await press('Enviar');
    await waitFor(() =>
      expect(body()).toMatchObject({
        body: 'Oi, @Ana e @todos',
        mentions: [
          { id: 'p1', name: 'Ana' },
          { id: 'all', name: 'todos' },
        ],
      }),
    );
  });

  test.each([
    [{ left: true, canSend: false }, /não faz mais parte dele/],
    [{ left: false, canSend: false }, /^Somente administradores/],
  ])('sem poder escrever, a caixa dá lugar ao motivo', async (change, reason) => {
    await open(openedGroup({ group: { size: 3, admin: false, ...change } }));
    expect(await screen.findByText(reason)).toBeTruthy();
    expect(screen.queryByLabelText('Mensagem')).toBeNull();
  });
});

test('dados da mensagem: quem leu, quem recebeu e quantas pessoas faltam', async () => {
  await openScreen(
    '/conversas/g1/mensagem?mensagem=m1',
    { _layout: Stack as ComponentType, 'conversas/[id]/mensagem': MessageInfoScreen },
    {
      'GET /whatsapp/summary': summary(),
      'GET /whatsapp/conversations/:id': openedGroup(),
      'GET /whatsapp/conversations/:id/messages': thread(answer('m1', { body: 'Reunião às 15h' })),
      'GET /whatsapp/messages/:id/receipts': {
        read: [{ id: 'p1', name: 'Ana', phone: null, at: '2026-12-22T14:05:00.000Z' }],
        delivered: [],
        pending: 1,
      },
    },
    { me: ATTENDANT },
  );
  expect(await screen.findByRole('header', { name: 'Lida por' })).toBeTruthy();
  expect(screen.getByText('Ana')).toBeTruthy();
  expect(screen.getByRole('header', { name: 'Entregue a' })).toBeTruthy();
  expect(screen.getByText('Falta 1 pessoa receber.')).toBeTruthy();
  await act(async () => undefined);
  expect(server.missing).toEqual([]);
});
