import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { FeedbackProvider } from '@orvya/ui';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { ApiError, api } from '@/lib/api';
import type { ChatMessage, ChatSummary } from './api';
import { CaptainAssistantProvider } from '../assistant/CaptainAssistant';
import CaptainChatPage from './CaptainChatPage';

const quick = vi.hoisted(() => ({ add: vi.fn() }));
vi.mock('@/app/quickAdd', () => ({ useQuickAdd: () => quick.add }));
vi.mock('@/lib/auth', () => ({
  useMe: () => ({
    user: { id: 'u1', name: 'Ana Souza' },
    tenant: { id: 't1', name: 'Escritório Teste', readOnly: false },
    memberships: [],
    features: {},
  }),
  usePerms: () => ({ can: () => true, canCreateActivity: () => true, readOnly: false }),
}));

// A conversa entra pelo lazy() do provider: carregada antes, o primeiro teste não espera a compilação dela.
beforeAll(async () => {
  await import('./CaptainChat');
});

const clients: QueryClient[] = [];
afterEach(() => {
  cleanup();
  clients.splice(0).forEach((c) => c.clear());
  vi.restoreAllMocks();
  quick.add.mockReset();
});

const NOW = new Date().toISOString();
const STATUS = {
  available: true,
  ready: true,
  canUse: true,
  features: {
    editor: true,
    publications: true,
    matters: true,
    copilot: true,
    knowledge: true,
    research: true,
    triage: true,
  },
  reason: null,
};
const CONFIG = {
  status: STATUS,
  mentionTypes: ['matter', 'contact', 'activity', 'document', 'publication'],
  skills: [
    {
      id: 'resumo',
      label: 'Resumir processo',
      group: 'Processos e agenda',
      description: 'Situação atual e próximos passos.',
      mention: 'matter',
      placeholder: 'Algo específico?',
    },
    {
      id: 'agenda',
      label: 'Minha semana',
      group: 'Processos e agenda',
      description: 'Prazos dos próximos 7 dias.',
      mention: null,
      placeholder: 'Filtrar?',
    },
    {
      id: 'minuta',
      label: 'Redigir minuta',
      group: 'Redação',
      description: 'Petição simples ou notificação.',
      mention: null,
      placeholder: 'Que minuta?',
    },
  ],
};
const chat = (over: Partial<ChatSummary> = {}): ChatSummary => ({
  id: 'c1',
  title: 'Contrato de honorários',
  pinned: false,
  lastMessageAt: NOW,
  createdAt: NOW,
  ...over,
});
const msg = (over: Partial<ChatMessage>): ChatMessage => ({
  id: 'x',
  role: 'ASSISTANT',
  content: '',
  parts: [],
  mentions: [],
  skill: null,
  proposals: [],
  status: 'OK',
  error: null,
  createdAt: NOW,
  ...over,
});

/** Resposta em eventos, partida em pedaços que cortam os quadros no meio (como chegam pela rede). */
function sse(events: [string, unknown][]) {
  const bytes = new TextEncoder().encode(
    events.map(([e, d]) => `event: ${e}\ndata: ${JSON.stringify(d)}\n\n`).join(''),
  );
  return new Response(
    new ReadableStream({
      start(controller) {
        for (let i = 0; i < bytes.length; i += 53) controller.enqueue(bytes.slice(i, i + 53));
        controller.close();
      },
    }),
    { headers: { 'Content-Type': 'text/event-stream' } },
  );
}

function Where() {
  const l = useLocation();
  return (
    <output aria-label="Endereço">
      {l.pathname}
      {l.search}
    </output>
  );
}

function open(path: string, get: (path: string, query?: unknown) => unknown, status: object = STATUS) {
  vi.spyOn(api, 'get').mockImplementation(async (p: string, q?: unknown) => {
    if (p === '/captain/status') return status as never;
    if (p === '/captain/chat/config') return CONFIG as never;
    const value = get(p, q);
    if (value instanceof Error) throw value;
    return value as never;
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  clients.push(client);
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <FeedbackProvider>
          <CaptainAssistantProvider>
            <Routes>
              <Route
                path="/app/captain/:chatId?"
                element={
                  <>
                    <CaptainChatPage />
                    <Where />
                  </>
                }
              />
            </Routes>
          </CaptainAssistantProvider>
        </FeedbackProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return client;
}

it('na conversa vazia saúda e sugere; a resposta chega em tempo real, com as consultas, a proposta e a conversa na URL', async () => {
  let created = false;
  const proposal = {
    type: 'DEADLINE',
    title: 'Contestação',
    titleItemId: 't-contestacao',
    date: '2026-03-23',
    time: null,
    matterId: 'm1',
    matterTitle: 'Silva x Banco',
    description: 'Prazo de 15 dias úteis.',
  };
  const answer = 'Você tem **2 prazos** nesta semana.';
  const saved = [
    msg({ id: 'mu1', role: 'USER', content: 'Quais prazos vencem nesta semana?' }),
    msg({
      id: 'ma1',
      content: answer,
      parts: [
        { type: 'tool', name: 'listar_prazos', label: 'Consultando os prazos', summary: '2 resultados' },
        { type: 'text', text: answer },
      ],
      proposals: [proposal as never],
    }),
  ];
  // Depois da resposta, a conversa relida do servidor é a mesma que chegou pelo stream.
  open('/app/captain', (p) => {
    if (p === '/captain/chats')
      return created ? [chat({ id: 'c9', title: 'Quais prazos vencem nesta semana?' })] : [];
    if (p === '/captain/chats/c9')
      return { chat: chat({ id: 'c9', title: 'Quais prazos vencem nesta semana?' }), messages: saved };
    return undefined;
  });
  const response = vi.spyOn(api, 'response').mockImplementation(async () => {
    created = true;
    return sse([
      ['start', { chat: chat({ id: 'c9', title: 'Quais prazos vencem nesta semana?' }), message: saved[0] }],
      ['tool', { index: 0, name: 'listar_prazos', label: 'Consultando os prazos' }],
      ['tool_done', { index: 0, summary: '2 resultados' }],
      ['proposal', { proposal }],
      ['text', { text: 'Você tem **2 prazos** ' }],
      ['text', { text: 'nesta semana.' }],
      ['done', { message: saved[1], chat: chat({ id: 'c9', title: 'Quais prazos vencem nesta semana?' }) }],
    ]);
  });

  expect(await screen.findByRole('heading', { name: 'Por onde começamos, Ana?' })).toBeTruthy();
  const suggestions = await screen.findByRole('list', { name: 'Sugerido' });
  expect(within(suggestions).getByText('Minha semana')).toBeTruthy();
  // A caixa fica no meio, com as sugestões embaixo dela, e traz processo, cliente e habilidade no "+".
  const boxAtStart = screen.getByLabelText('Mensagem para o Orvya IA');
  expect(suggestions.compareDocumentPosition(boxAtStart) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
  // Os atalhos seguem as sugestões da página, na mesma lista.
  expect(within(suggestions).getByText('Redigir uma petição, notificação ou contrato')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Mais opções' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Escolher processo ou cliente' })).toBeNull();
  // A lista inteira das conversas abre em "Conversas", no menu da tela cheia.
  expect(screen.queryByText('Suas conversas aparecem aqui. Só você as vê.')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Conversas' }));
  expect(await screen.findByText('Suas conversas aparecem aqui. Só você as vê.')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Voltar' }));

  const box = screen.getByLabelText('Mensagem para o Orvya IA');
  fireEvent.change(box, { target: { value: 'Quais prazos vencem nesta semana?' } });
  fireEvent.keyDown(box, { key: 'Enter' });

  expect(
    await screen.findByText(
      (_, el) => el?.tagName === 'P' && el.textContent === 'Você tem 2 prazos nesta semana.',
    ),
  ).toBeTruthy();
  expect(response).toHaveBeenCalledWith(
    'POST',
    '/captain/chat/messages',
    { chatId: null, content: 'Quais prazos vencem nesta semana?', mentions: [], skill: null },
    expect.objectContaining({ headers: { Accept: 'text/event-stream' } }),
  );
  // As sugestões se recolhem (saem da leitura de tela) e o composer é o mesmo: não perde o foco nem o que estiver nele.
  expect(screen.queryByRole('list', { name: 'Sugerido' })).toBeNull();
  expect(screen.getByLabelText('Mensagem para o Orvya IA')).toBe(box);
  await waitFor(() => expect(screen.getByLabelText('Endereço').textContent).toBe('/app/captain/c9'));
  expect(screen.getByText(/^Quais prazos vencem nesta semana\?$/, { selector: 'header p' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Conversas' }));
  const history = await screen.findByRole('navigation', { name: 'Histórico de conversas' });
  expect(
    await within(history).findByRole('button', { name: 'Quais prazos vencem nesta semana?' }),
  ).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Voltar' }));

  // As etapas ficam à vista, no passado, com o que cada consulta encontrou.
  expect(screen.getByText('Consultou prazos e audiências')).toBeTruthy();
  expect(screen.getByText(/2 resultados/)).toBeTruthy();

  expect(screen.getByText('Contestação')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Revisar e criar' }));
  expect(quick.add).toHaveBeenCalledWith(
    'DEADLINE',
    expect.objectContaining({
      title: 'Contestação',
      titleItemId: 't-contestacao',
      date: '2026-03-23',
      matterId: 'm1',
      matterLabel: 'Silva x Banco',
      description: 'Prazo de 15 dias úteis.',
    }),
  );
});

const DEADLINE = {
  type: 'DEADLINE',
  title: 'Contestação',
  date: '2026-03-23',
  time: null,
  matterId: null,
  matterTitle: null,
  description: null,
};
const review = () => screen.getByRole<HTMLButtonElement>('button', { name: 'Revisar e criar' });

it('a proposta que virou atividade continua marcada ao reabrir a conversa', async () => {
  let activityId: string | undefined;
  const get = (p: string) => {
    if (p === '/captain/chats') return [chat()];
    const proposals = [{ ...DEADLINE, activityId } as never];
    return p === '/captain/chats/c1' ? { chat: chat(), messages: [msg({ id: 'a1', proposals })] } : undefined;
  };
  const put = vi.spyOn(api, 'put').mockImplementation(async (_path: string, body?: unknown) => {
    activityId = (body as { activityId: string }).activityId;
    return undefined as never;
  });
  open('/app/captain/c1', get);
  fireEvent.click(await waitFor(review));
  act(() => quick.add.mock.calls[0][1].onSaved({ id: 'at9' }));
  expect(screen.getByText('Criado')).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Abrir Contestação' }).getAttribute('href')).toContain(
    '?activity=at9',
  );
  await waitFor(() =>
    expect(put).toHaveBeenCalledWith('/captain/chat/messages/a1/proposals/0', { activityId: 'at9' }),
  );

  // Depois de recarregar a página ou em outro aparelho, quem diz é o servidor.
  cleanup();
  open('/app/captain/c1', get);
  expect(await screen.findByText('Criado')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Revisar e criar' })).toBeNull();
});

it('a atividade proposta espera a resposta terminar para ser criada', async () => {
  const question = msg({ id: 'u1', role: 'USER', content: 'Crie o prazo' });
  const answer = msg({ id: 'a1', proposals: [DEADLINE as never] });
  let saved: ChatMessage[] = [];
  let finish = () => {};
  vi.spyOn(api, 'response').mockImplementation(async () => {
    const frame = (event: string, data: unknown) =>
      new TextEncoder().encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    return new Response(
      new ReadableStream({
        start(controller) {
          controller.enqueue(frame('start', { chat: chat(), message: question }));
          controller.enqueue(frame('proposal', { proposal: DEADLINE }));
          finish = () => {
            saved = [question, answer];
            controller.enqueue(frame('done', { message: answer, chat: chat() }));
            controller.close();
          };
        },
      }),
    );
  });
  open('/app/captain/c1', (p) =>
    p === '/captain/chats/c1' ? { chat: chat(), messages: saved } : p === '/captain/chats' ? [chat()] : [],
  );
  const box = await screen.findByLabelText('Mensagem para o Orvya IA');
  fireEvent.change(box, { target: { value: 'Crie o prazo' } });
  fireEvent.keyDown(box, { key: 'Enter' });
  expect((await waitFor(review)).disabled).toBe(true);
  finish();
  await waitFor(() => expect(review().disabled).toBe(false));
});

it('abre a conversa guardada, salva a minuta nos documentos, refaz a última resposta e exclui a conversa', async () => {
  const minuta = {
    type: 'DOCUMENT',
    title: 'Notificação extrajudicial',
    content: '## Notificação\n\nPrezado senhor, **notificamos**…',
    matterId: 'm1',
    matterTitle: 'Silva x Banco',
    contactId: null,
    contactName: null,
  };
  open('/app/captain/c1', (p) => {
    if (p === '/captain/chats')
      return [chat(), chat({ id: 'c2', title: 'Audiência de amanhã', pinned: true })];
    if (p === '/captain/chats/c1')
      return {
        chat: chat(),
        messages: [
          msg({
            id: 'm-u',
            role: 'USER',
            content: 'Redija a notificação',
            skill: 'minuta',
            mentions: [{ type: 'matter', id: 'm1', label: 'Silva x Banco' }],
          }),
          msg({
            id: 'm-a',
            content: 'Segue a minuta.',
            parts: [{ type: 'text', text: 'Segue a minuta.' }],
            proposals: [minuta as never],
          }),
        ],
      };
    return undefined;
  });
  const post = vi.spyOn(api, 'post').mockResolvedValue({ id: 'd1' } as never);
  const del = vi.spyOn(api, 'del').mockResolvedValue(undefined as never);

  expect(await screen.findByText('Segue a minuta.')).toBeTruthy();
  expect(screen.getByText(/^Contrato de honorários$/, { selector: 'header p' })).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Silva x Banco' }).getAttribute('href')).toBe('/app/matters/m1');
  expect(screen.getByText('/Redigir minuta')).toBeTruthy();
  // A conversa aberta fica marcada nas recentes do menu da tela cheia.
  expect(
    within(screen.getByRole('navigation', { name: 'Menu do Orvya IA' }))
      .getByRole('button', { name: 'Contrato de honorários' })
      .getAttribute('aria-current'),
  ).toBe('page');
  fireEvent.click(screen.getByRole('button', { name: 'Conversas' }));
  const history = await screen.findByRole('navigation', { name: 'Histórico de conversas' });
  expect(within(history).getByRole('region', { name: 'Fixadas' })).toBeTruthy();
  expect(
    within(within(history).getByRole('region', { name: 'Hoje' })).getByRole('button', {
      name: 'Contrato de honorários',
    }),
  ).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Voltar' }));

  // O botão do cabeçalho mostra os documentos da conversa; a lista sai quando um deles abre.
  fireEvent.click(screen.getByRole('button', { name: 'Documento desta conversa' }));
  const docs = screen.getByRole('complementary', { name: 'Documentos desta conversa' });
  expect(within(docs).getByRole('button', { name: 'Notificação extrajudicial' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Documento desta conversa' }));
  expect(screen.queryByRole('complementary', { name: 'Documentos desta conversa' })).toBeNull();

  // A minuta abre no painel ao lado do chat; de lá ela é salva.
  fireEvent.click(screen.getByRole('button', { name: 'Abrir documento Notificação extrajudicial' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Salvar nos documentos' }));
  await waitFor(() =>
    expect(post).toHaveBeenCalledWith('/documents/draft', {
      description: 'Notificação extrajudicial',
      contentHtml: '<h2>Notificação</h2><p>Prezado senhor, <strong>notificamos</strong>…</p>',
      matterId: 'm1',
      contactId: undefined,
      origin: 'CAPTAIN',
      blankTemplate: false,
    }),
  );
  expect(await screen.findByRole('button', { name: 'Abrir documento' })).toBeTruthy();

  const response = vi.spyOn(api, 'response').mockImplementation(async () =>
    sse([
      ['start', { chat: chat(), message: msg({ id: 'm-u', role: 'USER', content: 'Redija a notificação' }) }],
      ['text', { text: 'Nova versão da minuta.' }],
      [
        'done',
        {
          message: msg({
            id: 'm-a2',
            content: 'Nova versão da minuta.',
            parts: [{ type: 'text', text: 'Nova versão da minuta.' }],
          }),
          chat: chat(),
        },
      ],
    ]),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Refazer a resposta' }));
  expect(await screen.findByText('Nova versão da minuta.')).toBeTruthy();
  expect(screen.queryByText('Segue a minuta.')).toBeNull();
  expect(response).toHaveBeenCalledWith(
    'POST',
    '/captain/chat/messages',
    { chatId: 'c1', regenerate: true, messageId: 'm-a' },
    expect.anything(),
  );

  fireEvent.click(screen.getByRole('button', { name: 'Opções da conversa' }));
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Excluir' }));
  const dialog = await screen.findByRole('dialog', { name: 'Excluir conversa?' });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Excluir' }));
  await waitFor(() => expect(del).toHaveBeenCalledWith('/captain/chats/c1'));
  await waitFor(() => expect(screen.getByLabelText('Endereço').textContent).toBe('/app/captain'));
});

it('com os créditos no fim, a alteração já pedida ainda pode ser autorizada', async () => {
  const messages = [
    msg({ id: 'm-u', role: 'USER', content: 'Crie o prazo da contestação' }),
    msg({
      id: 'm-a',
      parts: [
        {
          type: 'tool',
          name: 'criar_atividade',
          label: 'Preparando a alteração',
          summary: null,
          approval: { state: 'requested', runId: 'r1', callId: 't1', title: 'Criar prazo', changes: [] },
        },
      ],
    }),
  ];
  const get = (p: string) =>
    p === '/captain/chats' ? [chat()] : p === '/captain/chats/c1' ? { chat: chat(), messages } : undefined;
  const allow = async () => (await screen.findByRole('button', { name: 'Pode fazer' })) as HTMLButtonElement;
  const spent = { ...STATUS, canUse: false, reason: 'Os créditos do Orvya IA deste mês acabaram.' };

  open('/app/captain/c1', get, { ...spent, canDecide: true });
  expect(await screen.findByText(spent.reason)).toBeTruthy();
  expect((await allow()).disabled).toBe(false);
  cleanup();
  // Quem o escritório não deixa usar também não autoriza.
  open('/app/captain/c1', get, { ...spent, canDecide: false });
  expect(await screen.findByText(spent.reason)).toBeTruthy();
  expect((await allow()).disabled).toBe(true);
});

it('renomeia a conversa aberta pela lista ou pelo cabeçalho, com um campo só e já focado', async () => {
  let title = 'Contrato de honorários';
  open('/app/captain/c1', (p) => {
    if (p === '/captain/chats') return [chat({ title })];
    if (p === '/captain/chats/c1')
      return {
        chat: chat({ title }),
        messages: [msg({ id: 'm-a', content: 'Oi.', parts: [{ type: 'text', text: 'Oi.' }] })],
      };
    return undefined;
  });
  const patch = vi.spyOn(api, 'patch').mockImplementation(async (_p: string, body?: unknown) => {
    title = (body as { title: string }).title;
    return chat({ title }) as never;
  });
  expect(await screen.findByText('Oi.')).toBeTruthy();

  // Pela lista (as recentes do menu da tela cheia): a conversa aberta também está no cabeçalho, mas só a lista vira
  // campo (dois campos disputavam o foco).
  const list = await screen.findByRole('navigation', { name: 'Menu do Orvya IA' });
  fireEvent.click(
    await within(list).findByRole('button', { name: 'Opções da conversa Contrato de honorários' }),
  );
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Renomear' }));
  const field = await screen.findByRole('textbox', { name: 'Nome da conversa' });
  expect(screen.getAllByRole('textbox', { name: 'Nome da conversa' })).toHaveLength(1);
  expect(within(screen.getByRole('navigation', { name: 'Menu do Orvya IA' })).getByRole('textbox')).toBe(
    field,
  );
  await waitFor(() => expect(document.activeElement).toBe(field));
  fireEvent.change(field, { target: { value: 'Honorários do contrato novo' } });
  fireEvent.keyDown(field, { key: 'Enter' });
  await waitFor(() =>
    expect(patch).toHaveBeenCalledWith('/captain/chats/c1', { title: 'Honorários do contrato novo' }),
  );
  // O nome novo aparece no cabeçalho.
  expect(await screen.findByText(/^Honorários do contrato novo$/, { selector: 'header p' })).toBeTruthy();

  // Pelo cabeçalho: o campo fica no lugar do título e o Escape desiste sem gravar.
  fireEvent.click(screen.getByRole('button', { name: 'Opções da conversa' }));
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Renomear' }));
  const inHeader = await screen.findByRole('textbox', { name: 'Nome da conversa' });
  expect(screen.getAllByRole('textbox', { name: 'Nome da conversa' })).toHaveLength(1);
  expect(inHeader.closest('header')).toBeTruthy();
  fireEvent.keyDown(inHeader, { key: 'Escape' });
  expect(screen.queryByRole('textbox', { name: 'Nome da conversa' })).toBeNull();
  expect(patch).toHaveBeenCalledTimes(1);
});

it('a pergunta recusada antes de começar volta para a caixa; parar guarda a resposta como interrompida', async () => {
  open('/app/captain', (p) => {
    if (p === '/captain/chats') return [];
    if (p === '/captain/chats/c5')
      return {
        chat: chat({ id: 'c5', title: 'Resuma o processo' }),
        messages: [msg({ id: 'u5', role: 'USER', content: 'Resuma o processo' })],
      };
    return undefined;
  });
  const response = vi
    .spyOn(api, 'response')
    .mockRejectedValueOnce(
      new ApiError(422, 'CAPTAIN_LIMIT', 'O escritório chegou ao teto de ações do mês.'),
    );
  const box = (await screen.findByLabelText('Mensagem para o Orvya IA')) as HTMLTextAreaElement;
  fireEvent.change(box, { target: { value: 'Resuma o processo' } });
  fireEvent.keyDown(box, { key: 'Enter' });
  expect(await screen.findByText('O escritório chegou ao teto de ações do mês.')).toBeTruthy();
  await waitFor(() =>
    expect((screen.getByLabelText('Mensagem para o Orvya IA') as HTMLTextAreaElement).value).toBe(
      'Resuma o processo',
    ),
  );
  expect(screen.getByRole('heading', { name: 'Por onde começamos, Ana?' })).toBeTruthy();

  response.mockImplementationOnce(async (_m, _p, _b, options) => {
    const encoder = new TextEncoder();
    return new Response(
      new ReadableStream({
        start(controller) {
          controller.enqueue(
            encoder.encode(
              `event: start\ndata: ${JSON.stringify({ chat: chat({ id: 'c5', title: 'Resuma o processo' }), message: msg({ id: 'u5', role: 'USER', content: 'Resuma o processo' }) })}\n\n`,
            ),
          );
          controller.enqueue(
            encoder.encode(`event: text\ndata: ${JSON.stringify({ text: 'Começando o resumo' })}\n\n`),
          );
          options?.signal?.addEventListener('abort', () =>
            controller.error(new DOMException('Interrompida', 'AbortError')),
          );
        },
      }),
    );
  });
  const again = screen.getByLabelText('Mensagem para o Orvya IA');
  fireEvent.keyDown(again, { key: 'Enter' });
  expect(await screen.findByText('Começando o resumo')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Parar a resposta' }));
  expect(await screen.findByText('Resposta interrompida.')).toBeTruthy();
  expect(screen.getByText('Começando o resumo')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Enviar' })).toBeTruthy();
});

it('a recusa de um anexo diz o motivo, e não o aviso geral de revisar os campos', async () => {
  open('/app/captain', () => []);
  const reason = '«foto.png» não é um arquivo válido do tipo informado.';
  vi.spyOn(api, 'response').mockRejectedValueOnce(
    new ApiError(422, 'VALIDATION_ERROR', 'Revise os campos indicados', {
      fieldErrors: [{ path: 'attachments', message: reason }],
    }),
  );
  const box = await screen.findByLabelText('Mensagem para o Orvya IA');
  fireEvent.change(box, { target: { value: 'O que aparece na foto?' } });
  fireEvent.keyDown(box, { key: 'Enter' });
  expect(await screen.findByText(reason)).toBeTruthy();
  expect(screen.queryByText('Revise os campos indicados')).toBeNull();
});

it('sem internet, a pergunta volta para a caixa e a resposta anterior continua, sem "Tentar de novo"', async () => {
  open('/app/captain/c1', (p) =>
    p === '/captain/chats/c1'
      ? {
          chat: chat(),
          messages: [
            msg({ id: 'u1', role: 'USER', content: 'Primeira pergunta' }),
            msg({ id: 'a1', parts: [{ type: 'text', text: 'Resposta anterior' }] }),
          ],
        }
      : p === '/captain/chats'
        ? [chat()]
        : [],
  );
  const response = vi.spyOn(api, 'response').mockRejectedValueOnce(new TypeError('Failed to fetch'));
  expect(await screen.findByText('Resposta anterior')).toBeTruthy();
  const box = screen.getByLabelText('Mensagem para o Orvya IA');
  fireEvent.change(box, { target: { value: 'Segunda pergunta' } });
  fireEvent.keyDown(box, { key: 'Enter' });
  expect(await screen.findByText(/Sem conexão com o Orvya/)).toBeTruthy();
  await waitFor(() =>
    expect((screen.getByLabelText('Mensagem para o Orvya IA') as HTMLTextAreaElement).value).toBe(
      'Segunda pergunta',
    ),
  );
  expect(screen.getByText('Resposta anterior')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Tentar de novo' })).toBeNull();
  expect(response).toHaveBeenCalledTimes(1);
});

it('pedido recusado: o cartão continua à espera da autorização e a resposta que seria refeita, na tela', async () => {
  const messages = [
    msg({ id: 'u1', role: 'USER', content: 'Crie o prazo da contestação' }),
    msg({
      id: 'a1',
      parts: [
        {
          type: 'tool',
          name: 'criar_atividade',
          label: 'Preparando a alteração',
          summary: null,
          approval: { state: 'requested', runId: 'r1', callId: 't1', title: 'Criar prazo', changes: [] },
        },
      ],
    }),
  ];
  open('/app/captain/c1', (p) =>
    p === '/captain/chats/c1' ? { chat: chat(), messages } : p === '/captain/chats' ? [chat()] : [],
  );
  const reason = 'O Orvya IA está respondendo a muitas conversas agora. Tente de novo em instantes.';
  const response = vi.spyOn(api, 'response').mockRejectedValue(new ApiError(429, 'RATE_LIMITED', reason));
  const canAllow = () =>
    waitFor(() =>
      expect((screen.getByRole('button', { name: 'Pode fazer' }) as HTMLButtonElement).disabled).toBe(false),
    );
  await canAllow();

  const box = screen.getByLabelText('Mensagem para o Orvya IA');
  fireEvent.change(box, { target: { value: 'E a audiência?' } });
  fireEvent.keyDown(box, { key: 'Enter' });
  expect(await screen.findByText(reason)).toBeTruthy();
  await canAllow();
  await waitFor(() =>
    expect((screen.getByLabelText('Mensagem para o Orvya IA') as HTMLTextAreaElement).value).toBe(
      'E a audiência?',
    ),
  );

  fireEvent.click(screen.getByRole('button', { name: 'Refazer a resposta' }));
  await waitFor(() => expect(response).toHaveBeenCalledTimes(2));
  await canAllow();
});

it('os anexos seguem como arquivos, ao lado dos campos da pergunta', async () => {
  const question = msg({ id: 'u1', role: 'USER', content: 'O que diz?' });
  const answer = msg({ id: 'a1', content: 'Pronto', parts: [{ type: 'text', text: 'Pronto' }] });
  open('/app/captain', (p) =>
    p === '/captain/chats/c1' ? { chat: chat(), messages: [question, answer] } : [],
  );
  const response = vi.spyOn(api, 'response').mockImplementation(async () =>
    sse([
      ['start', { chat: chat(), message: question }],
      ['done', { message: answer, chat: chat() }],
    ]),
  );
  // O jsdom não implementa `arrayBuffer` nos arquivos.
  const pdf = Object.assign(new File(['%PDF-1.4'], 'peticao.pdf', { type: 'application/pdf' }), {
    arrayBuffer: async () => new TextEncoder().encode('%PDF-1.4').buffer,
  });
  const box = await screen.findByLabelText('Mensagem para o Orvya IA');
  fireEvent.paste(box, { clipboardData: { files: [pdf], getData: () => '' } });
  fireEvent.change(box, { target: { value: 'O que diz?' } });
  fireEvent.keyDown(box, { key: 'Enter' });
  expect(await screen.findByText('Pronto')).toBeTruthy();
  const form = response.mock.calls[0][2] as FormData;
  expect(JSON.parse(String(form.get('payload')))).toEqual({
    chatId: null,
    content: 'O que diz?',
    mentions: [],
    skill: null,
  });
  expect((form.getAll('files[]') as File[]).map(({ name, type, size }) => [name, type, size])).toEqual([
    ['peticao.pdf', 'application/pdf', 8],
  ]);
});

it('a pergunta com anexo não segue para a conversa aberta enquanto ele era lido, e a seguinte não some', async () => {
  const other = chat({ id: 'c2', title: 'Audiência de amanhã' });
  open('/app/captain/c1', (p) => {
    if (p === '/captain/chats') return [chat(), other];
    if (p === '/captain/chats/c1') return { chat: chat(), messages: [] };
    return p === '/captain/chats/c2' ? { chat: other, messages: [] } : undefined;
  });
  const response = vi.spyOn(api, 'response');
  let read = () => {};
  const pdf = Object.assign(new File(['%PDF-1.4'], 'peticao.pdf', { type: 'application/pdf' }), {
    arrayBuffer: () =>
      new Promise<void>((resolve) => {
        read = resolve;
      }).then(() => new TextEncoder().encode('%PDF-1.4').buffer),
  });
  const box = (await screen.findByLabelText('Mensagem para o Orvya IA')) as HTMLTextAreaElement;
  fireEvent.paste(box, { clipboardData: { files: [pdf], getData: () => '' } });
  fireEvent.change(box, { target: { value: 'O que diz?' } });
  fireEvent.keyDown(box, { key: 'Enter' });
  expect(box.value).toBe('');
  fireEvent.change(box, { target: { value: 'E o prazo?' } });
  fireEvent.keyDown(box, { key: 'Enter' });
  expect(box.value).toBe('E o prazo?');

  fireEvent.click((await screen.findAllByText('Audiência de amanhã'))[0]);
  await waitFor(() => expect(screen.getByLabelText('Endereço').textContent).toBe('/app/captain/c2'));
  read();
  await waitFor(() => expect(box.value).toBe('O que diz?\n\nE o prazo?'));
  expect(screen.getByText('peticao.pdf')).toBeTruthy();
  expect(response).not.toHaveBeenCalled();
});

it('a pergunta recusada depois de trocar de conversa espera na caixa da conversa dela', async () => {
  let refuse = (_: Error) => {};
  vi.spyOn(api, 'response').mockImplementation(
    () => new Promise((_, reject) => void (refuse = reject)) as never,
  );
  open('/app/captain/c1', (p) =>
    p === '/captain/chats/c1' ? { chat: chat(), messages: [] } : p === '/captain/chats' ? [chat()] : [],
  );
  const box = () => screen.getByLabelText('Mensagem para o Orvya IA') as HTMLTextAreaElement;
  await screen.findByLabelText('Mensagem para o Orvya IA');
  fireEvent.change(box(), { target: { value: 'Resuma o processo' } });
  fireEvent.keyDown(box(), { key: 'Enter' });
  await waitFor(() => expect(box().value).toBe(''));
  await waitFor(() => expect(api.response).toHaveBeenCalled());
  fireEvent.click(screen.getAllByRole('button', { name: 'Novo chat' })[0]);
  await waitFor(() => expect(screen.getByLabelText('Endereço').textContent).toBe('/app/captain'));
  refuse(new ApiError(422, 'CAPTAIN_LIMIT', 'O escritório chegou ao teto de ações do mês.'));
  expect(await screen.findByText('O escritório chegou ao teto de ações do mês.')).toBeTruthy();
  expect(box().value).toBe('');
  fireEvent.click(screen.getAllByText('Contrato de honorários')[0]);
  await waitFor(() => expect(box().value).toBe('Resuma o processo'));
});

it('ao trocar de conversa, a resposta segue em segundo plano sem fechar a leitura', async () => {
  const post = vi.spyOn(api, 'post').mockResolvedValue(undefined as never);
  let signal: AbortSignal | undefined;
  let finish = () => {};
  vi.spyOn(api, 'response').mockImplementation(async (_m, _p, _b, options) => {
    signal = options?.signal;
    const encoder = new TextEncoder();
    const frame = (event: string, data: unknown) =>
      encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    return new Response(
      new ReadableStream({
        start(controller) {
          controller.enqueue(
            frame('start', { chat: chat(), message: msg({ id: 'u5', role: 'USER', content: 'Resuma' }) }),
          );
          controller.enqueue(frame('text', { text: 'Começando' }));
          finish = () => {
            controller.enqueue(
              frame('done', { message: msg({ id: 'a5', content: 'Pronto' }), chat: chat() }),
            );
            controller.close();
          };
        },
      }),
    );
  });
  let saved: ChatMessage[] = [];
  open('/app/captain/c1', (p) =>
    p === '/captain/chats/c1' ? { chat: chat(), messages: saved } : p === '/captain/chats' ? [chat()] : [],
  );
  const box = await screen.findByLabelText('Mensagem para o Orvya IA');
  fireEvent.change(box, { target: { value: 'Resuma' } });
  fireEvent.keyDown(box, { key: 'Enter' });
  expect(await screen.findByText('Começando')).toBeTruthy();
  fireEvent.click(screen.getAllByRole('button', { name: 'Novo chat' })[0]);
  await waitFor(() => expect(screen.queryByText('Começando')).toBeNull());
  expect(signal?.aborted).toBe(false);
  expect(post).not.toHaveBeenCalledWith('/captain/chats/c1/stop');
  saved = [
    msg({ id: 'u5', role: 'USER', content: 'Resuma' }),
    msg({ id: 'a5', content: 'Pronto', parts: [{ type: 'text', text: 'Pronto' }] }),
  ];
  finish();
  // A resposta que terminou não invade a conversa nova, e está na conversa dela quando a pessoa volta.
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(screen.queryByText('Pronto')).toBeNull();
  fireEvent.click(screen.getAllByText('Contrato de honorários')[0]);
  expect(await screen.findByText('Pronto')).toBeTruthy();
});

it('de volta à conversa, acompanha a resposta que segue no servidor até o fim e pode parar', async () => {
  const post = vi.spyOn(api, 'post').mockResolvedValue(undefined as never);
  const question = msg({ id: 'u1', role: 'USER', content: 'Analise' });
  const live = msg({
    id: 'a1',
    status: 'STREAMING',
    live: true,
    startedAt: NOW,
    parts: [{ type: 'text', text: 'Até aqui' }],
  });
  let answer = live;
  open('/app/captain/c1', (p) =>
    p === '/captain/chats/c1'
      ? { chat: chat(), messages: [question, answer] }
      : p === '/captain/chats'
        ? [chat()]
        : [],
  );
  expect(await screen.findByText('Até aqui')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Parar a resposta' }));
  await waitFor(() => expect(post).toHaveBeenCalledWith('/captain/chats/c1/stop'));
  answer = msg({ id: 'a1', parts: [{ type: 'text', text: 'Até aqui e o fim' }] });
  expect(await screen.findByText('Até aqui e o fim', {}, { timeout: 4000 })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Enviar' })).toBeTruthy();
});

it('sem o Orvya IA ligado no escritório, explica e leva às configurações', async () => {
  vi.spyOn(api, 'get').mockImplementation(
    async (p: string) =>
      (p === '/captain/status' ? { available: true, features: { copilot: false } } : []) as never,
  );
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  clients.push(client);
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/app/captain']}>
        <FeedbackProvider>
          <CaptainAssistantProvider>
            <Routes>
              <Route path="/app/captain/:chatId?" element={<CaptainChatPage />} />
              <Route path="*" element={<Where />} />
            </Routes>
          </CaptainAssistantProvider>
        </FeedbackProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  expect(await screen.findByText('O Orvya IA não está ativo neste escritório')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Abrir as configurações do Orvya IA' }));
  await waitFor(() => expect(screen.getByLabelText('Endereço').textContent).toBe('/app/config/captain'));
});

it('vindo de um processo, a caixa já chega com o processo citado (pelo estado da navegação, fora da URL)', async () => {
  vi.spyOn(api, 'get').mockImplementation(
    async (p: string) =>
      (p === '/captain/status' ? STATUS : p === '/captain/chat/config' ? CONFIG : []) as never,
  );
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  clients.push(client);
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter
        initialEntries={[
          {
            pathname: '/app/captain',
            state: { captain: { mention: { type: 'matter', id: 'm1', label: 'Silva x Banco' } } },
          },
        ]}
      >
        <FeedbackProvider>
          <CaptainAssistantProvider>
            <Routes>
              <Route
                path="/app/captain/:chatId?"
                element={
                  <>
                    <CaptainChatPage />
                    <Where />
                  </>
                }
              />
            </Routes>
          </CaptainAssistantProvider>
        </FeedbackProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  // O item citado vira um selo na caixa, com o × para tirá-lo.
  expect(await screen.findByRole('button', { name: 'Tirar Silva x Banco' })).toBeTruthy();
  expect(screen.getByText('Silva x Banco')).toBeTruthy();
  expect(screen.getByLabelText('Endereço').textContent).toBe('/app/captain');
});

it('a pesquisa do menu filtra as conversas ali mesmo, sem sair da conversa aberta', async () => {
  const asked: unknown[] = [];
  open('/app/captain/c1', (p, q) => {
    if (p === '/captain/chats') {
      asked.push(q);
      return (q as { q?: string } | undefined)?.q ? [] : [chat()];
    }
    if (p === '/captain/chats/c1')
      return {
        chat: chat(),
        messages: [msg({ id: 'm-a', content: 'Oi.', parts: [{ type: 'text', text: 'Oi.' }] })],
      };
    return undefined;
  });
  const menu = await screen.findByRole('navigation', { name: 'Menu do Orvya IA' });
  expect(await within(menu).findByRole('button', { name: 'Contrato de honorários' })).toBeTruthy();
  fireEvent.change(within(menu).getByLabelText('Pesquisar nas conversas'), { target: { value: 'aluguel' } });
  expect(await within(menu).findByText('Nenhuma conversa encontrada.')).toBeTruthy();
  expect(asked).toContainEqual({ q: 'aluguel' });
  expect(screen.getByText('Oi.')).toBeTruthy();
});

it('Documentos lista o que o Orvya IA criou, abre ao lado e leva à conversa de onde saiu', async () => {
  const proposal = {
    type: 'DOCUMENT',
    title: 'Minuta do acordo',
    content: '## Acordo',
    matterId: null,
    matterTitle: null,
    contactId: null,
    contactName: null,
  };
  open('/app/captain', (p) => {
    if (p === '/captain/chats') return [chat()];
    if (p === '/captain/chat/documents')
      return {
        items: [{ chatId: 'c1', chatTitle: 'Contrato de honorários', createdAt: NOW, proposal }],
        total: 1,
        page: 1,
        perPage: 30,
      };
    if (p === '/captain/chats/c1') return { chat: chat(), messages: [] };
    return undefined;
  });
  fireEvent.click(await screen.findByRole('button', { name: 'Documentos' }));
  const list = await screen.findByRole('list', { name: 'Documentos criados' });
  fireEvent.click(within(list).getByRole('button', { name: 'Abrir documento Minuta do acordo' }));
  expect(await screen.findByRole('button', { name: 'Salvar nos documentos' })).toBeTruthy();
  fireEvent.click(within(list).getByRole('button', { name: 'Opções de Minuta do acordo' }));
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Abrir a conversa' }));
  await waitFor(() => expect(screen.getByLabelText('Endereço').textContent).toBe('/app/captain/c1'));
});
