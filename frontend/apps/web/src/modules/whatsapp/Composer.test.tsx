import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { FeedbackProvider } from '@orvya/ui';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { api } from '@/lib/api';
import type { ConversationDetail, QuickReply } from './api';
import { Composer } from './Composer';
import { fillDraft, setDraft, setDraftFiles } from './drafts';
import { FormattedLine } from './FormattedText';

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
  blocked: false,
  lists: [],
  pinned: false,
  favorite: false,
  muted: false,
  markedUnread: false,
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
  localStorage.clear();
  // O jsdom não rola a tela.
  Element.prototype.scrollIntoView = vi.fn();
  vi.spyOn(api, 'get').mockResolvedValue(REPLIES as never);
});
afterEach(() => {
  cleanup();
  setDraft('conv1', '');
  setDraftFiles('conv1', null);
  clients.splice(0).forEach((client) => client.clear());
  vi.restoreAllMocks();
});

async function setup(canSuggest = false, stage?: HTMLElement, onSentThen = vi.fn()) {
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
          canSuggest={canSuggest}
          onTemplate={vi.fn()}
          onManageReplies={onManageReplies}
          onSentThen={onSentThen}
          stage={stage}
        />
      </FeedbackProvider>
    </QueryClientProvider>,
  );
  const box = screen.getByRole('textbox', { name: 'Mensagem' });
  await act(async () => {});
  /** O jsdom não digita em contenteditable: seleciona tudo e cola o texto novo por cima. */
  const type = (value: string, html = '') => {
    fireEvent.keyDown(box, { key: 'a', ctrlKey: true });
    fireEvent.paste(box, {
      clipboardData: { getData: (kind: string) => (kind === 'text/html' ? html : value) },
    });
  };
  const value = () => [...box.querySelectorAll('p')].map((line) => line.textContent).join('\n');
  const sent = () => post.mock.calls.filter(([path]) => String(path).endsWith('/messages'));
  return { box, type, value, post, sent, onManageReplies };
}

/** O menu do Radix abre no pointerdown, que o jsdom não completa: pelo teclado, é o mesmo caminho. */
const openMenu = (name: 'Adicionar' | 'Mais ações') =>
  fireEvent.keyDown(screen.getByRole('button', { name }), { key: 'Enter' });

it('as ferramentas ficam embaixo do campo e, à direita, o enviar; com texto, a voz espera', async () => {
  const { type } = await setup(true);
  const button = (name: string) => screen.getByRole('button', { name });
  const area = (name: string) =>
    button(name).closest('[data-composer-area]')?.getAttribute('data-composer-area');
  for (const name of ['Adicionar', 'Emojis', 'Documento', 'Sugerir resposta', 'Mais ações'])
    expect(area(name)).toBe('tools');
  for (const name of ['Gravar mensagem de voz', 'Enviar']) expect(area(name)).toBe('submit');
  // O + vem sempre primeiro, e o "…", por último.
  const tools = document.querySelectorAll('[data-composer-area="tools"] button');
  expect(tools[0]).toBe(button('Adicionar'));
  expect(tools[tools.length - 1]).toBe(button('Mais ações'));
  expect(button('Enviar').hasAttribute('disabled')).toBe(true);
  type('Olá');
  expect(button('Enviar').hasAttribute('disabled')).toBe(false);
  expect(button('Gravar mensagem de voz').hasAttribute('disabled')).toBe(true);
});

it('Ctrl+Shift+Enter envia e, com a mensagem entregue, fecha a conversa', async () => {
  const onSentThen = vi.fn();
  const { box, type, sent } = await setup(false, undefined, onSentThen);
  type('Até logo');
  fireEvent.keyDown(box, { key: 'Enter', ctrlKey: true, shiftKey: true });
  await waitFor(() => expect(onSentThen).toHaveBeenCalledWith('close'));
  expect(sent()).toHaveLength(1);
});

it.each(['UNCONFIRMED', 'FAILED'])('com a mensagem em %s, a conversa não fecha', async (status) => {
  const onSentThen = vi.fn();
  const { box, type, sent, post } = await setup(false, undefined, onSentThen);
  post.mockResolvedValueOnce({ id: 'm1', clientId: 'x', sentAt: '2026-12-28T12:00:00Z', status } as never);
  type('Até logo');
  fireEvent.keyDown(box, { key: 'Enter', ctrlKey: true, shiftKey: true });
  await waitFor(() => expect(sent()).toHaveLength(1));
  await act(async () => {});
  expect(onSentThen).not.toHaveBeenCalled();
});

it('a barra abre a lista, filtra, e Enter preenche sem enviar', async () => {
  const { box, type, sent, value } = await setup();
  type('/');
  expect(await screen.findAllByRole('option')).toHaveLength(3);
  type('/bom');
  expect(screen.getAllByRole('option')).toHaveLength(1);
  fireEvent.keyDown(box, { key: 'Enter' });
  await waitFor(() => expect(value()).toBe('Bom dia, Ana!'));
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
  const { box, type, sent, value } = await setup();
  type('/processo');
  await screen.findAllByRole('option');
  fireEvent.keyDown(box, { key: 'Tab' });
  await waitFor(() => expect(value()).toContain('{{processo.numero}}'));
  fireEvent.keyDown(box, { key: 'Enter' });
  await act(async () => {});
  expect(sent()).toHaveLength(0);
  expect(value()).toContain('{{processo.numero}}');
});

it('sem resultado, oferece criar com o atalho digitado', async () => {
  const { type, onManageReplies } = await setup();
  type('/honorarios');
  fireEvent.click(await screen.findByRole('button', { name: 'Criar /honorarios' }));
  expect(onManageReplies).toHaveBeenCalledWith({ create: 'honorarios' });
});

it('envia o texto uma vez e limpa a caixa', async () => {
  const { box, type, sent, value } = await setup();
  type('Olá, Ana');
  fireEvent.keyDown(box, { key: 'Enter' });
  await waitFor(() => expect(sent()).toHaveLength(1));
  expect(sent()[0][1]).toMatchObject({ body: 'Olá, Ana', clientId: expect.any(String) });
  await waitFor(() => expect(value()).toBe(''));
});

const PNG = (name: string) => new File(['x'], name, { type: 'image/png' });
const drop = (box: HTMLElement, ...files: File[]) =>
  fireEvent.drop(box.closest('form')!, { dataTransfer: { files, types: ['Files'] } });
const uploads = () =>
  vi
    .spyOn(api, 'upload')
    .mockResolvedValue({ id: 'm2', clientId: 'y', sentAt: '2026-12-28T12:00:00Z' } as never);
/** O jsdom não tem endereço local de arquivo. */
const withUrls = () => {
  URL.createObjectURL = vi.fn(() => 'blob:foto');
  URL.revokeObjectURL = vi.fn();
};

const bodies = (upload: ReturnType<typeof uploads>) =>
  upload.mock.calls.map(([, form]) => (form as FormData).get('body'));

it('um arquivo só leva o texto da caixa como legenda', async () => {
  withUrls();
  const upload = uploads();
  const { box, type, value, sent } = await setup();
  drop(box, PNG('frente.png'));
  // O cartão traz o nome sem a extensão, o tamanho e o tipo.
  const cards = await screen.findByRole('list', { name: 'Arquivos anexados' });
  expect(within(cards).getByRole('listitem').textContent).toBe('frente1 KB · PNG');
  // A imagem aparece no lugar do ícone; se o navegador não a abre, o ícone volta.
  const image = cards.querySelector('img')!;
  expect(image.getAttribute('src')).toBe('blob:foto');
  fireEvent.error(image);
  expect(cards.querySelector('img')).toBeNull();
  expect(cards.querySelector('[data-symbol="camera"]')).not.toBeNull();
  expect(screen.getByRole('button', { name: 'Gravar mensagem de voz' }).hasAttribute('disabled')).toBe(true);
  type('Segue a frente');
  fireEvent.keyDown(box, { key: 'Enter' });
  await waitFor(() => expect(upload).toHaveBeenCalledTimes(1));
  expect(bodies(upload)).toEqual(['Segue a frente']);
  expect(sent()).toHaveLength(0);
  expect(screen.queryByRole('list', { name: 'Arquivos anexados' })).toBeNull();
  await waitFor(() => expect(value()).toBe(''));
});

it('a imagem copiada da tela ganha um nome; o arquivo copiado de uma pasta mantém o dele', async () => {
  withUrls();
  const { box } = await setup();
  const paste = (file: File) =>
    fireEvent.paste(box, { clipboardData: { files: [file], items: [], getData: () => '' } });
  paste(PNG('image.png'));
  expect(
    await screen.findByRole('button', { name: 'Tirar Imagem da área de transferência.png' }),
  ).toBeTruthy();
  paste(PNG('frente.png'));
  expect(await screen.findByRole('button', { name: 'Tirar frente.png' })).toBeTruthy();
});

it('com mais de um arquivo, o texto sai antes, numa mensagem só dele', async () => {
  withUrls();
  const upload = uploads();
  const { box, type, sent } = await setup();
  type('Seguem os dois lados');
  drop(box, PNG('frente.png'), PNG('verso.png'));
  await screen.findByRole('button', { name: 'Tirar verso.png' });
  fireEvent.click(screen.getByRole('button', { name: 'Enviar' }));
  await waitFor(() => expect(upload).toHaveBeenCalledTimes(2));
  expect(bodies(upload)).toEqual([null, null]);
  expect(sent()).toHaveLength(1);
  expect(sent()[0][1]).toMatchObject({ body: 'Seguem os dois lados' });
});

it('o arquivo sai sem texto, e tirar o único anexo mantém o que estava escrito', async () => {
  withUrls();
  const upload = uploads();
  const { box, type, value } = await setup();
  const submit = () => screen.getByRole('button', { name: 'Enviar' });
  drop(box, PNG('foto.png'));
  await waitFor(() => expect(submit().hasAttribute('disabled')).toBe(false));
  type('Veja só');
  fireEvent.click(screen.getByRole('button', { name: 'Tirar foto.png' }));
  expect(screen.queryByRole('list', { name: 'Arquivos anexados' })).toBeNull();
  expect(value()).toBe('Veja só');
  type('');
  drop(box, PNG('foto.png'));
  await screen.findByRole('button', { name: 'Tirar foto.png' });
  fireEvent.keyDown(box, { key: 'Enter' });
  await waitFor(() => expect(upload).toHaveBeenCalledTimes(1));
});

it('trocar de conversa e voltar mantém os anexos', async () => {
  withUrls();
  const { box } = await setup();
  drop(box, PNG('foto.png'));
  await screen.findByRole('button', { name: 'Tirar foto.png' });
  cleanup();
  await setup();
  expect(screen.getByRole('button', { name: 'Tirar foto.png' })).toBeTruthy();
});

it('arquivos soltos em qualquer ponto da conversa entram como anexos', async () => {
  withUrls();
  const stage = document.createElement('div');
  document.body.append(stage);
  await setup(false, stage);
  fireEvent.dragOver(stage, { dataTransfer: { types: ['Files'] } });
  expect(within(stage).getByText('Solte os arquivos aqui')).toBeTruthy();
  fireEvent.drop(stage, { dataTransfer: { files: [PNG('foto.png')], types: ['Files'] } });
  expect(await screen.findByRole('button', { name: 'Tirar foto.png' })).toBeTruthy();
  expect(within(stage).queryByText('Solte os arquivos aqui')).toBeNull();
  cleanup();
  stage.remove();
});

it('a resposta rápida com anexo sai com o texto dela, antes dos arquivos da pessoa', async () => {
  withUrls();
  const attachment = { name: 'contrato.pdf', mime: 'application/pdf', type: 'document', size: 10 };
  vi.mocked(api.get).mockResolvedValue([
    { ...reply('r4', 'contrato', 'Segue o contrato.'), attachment },
  ] as never);
  const upload = uploads();
  const { box, type, sent, value } = await setup();
  type('/contrato');
  await screen.findAllByRole('option');
  fireEvent.keyDown(box, { key: 'Enter' });
  await waitFor(() => expect(value()).toBe('Segue o contrato.'));
  drop(box, PNG('rg.png'));
  await screen.findByRole('button', { name: 'Tirar rg.png' });
  expect(screen.getByRole('button', { name: 'Tirar contrato.pdf' })).toBeTruthy();
  fireEvent.keyDown(box, { key: 'Enter' });
  await waitFor(() => expect(upload).toHaveBeenCalledTimes(1));
  expect(bodies(upload)).toEqual([null]);
  expect(sent()).toHaveLength(1);
  expect(sent()[0][1]).toMatchObject({ body: 'Segue o contrato.', quickReplyId: 'r4' });
});

it('a sugestão não apaga o que a pessoa escreveu enquanto esperava', async () => {
  const { type, post, value } = await setup(true);
  let finish = (_: unknown) => {};
  post.mockImplementationOnce((() => new Promise((resolve) => (finish = resolve))) as never);
  fireEvent.click(screen.getByRole('button', { name: /Sugerir resposta/ }));
  type('Já estou vendo');
  await waitFor(() => expect(post).toHaveBeenCalled());
  await act(async () => finish({ text: 'Olá! Como posso ajudar?' }));
  expect(value()).toBe('Já estou vendo');
  fireEvent.click(await screen.findByRole('button', { name: 'Usar a sugestão' }));
  await waitFor(() => expect(value()).toBe('Olá! Como posso ajudar?'));
});

it('o botão do Orvya IA some quando a pessoa começa a digitar e volta com a caixa vazia', async () => {
  const { box, type } = await setup(true);
  const button = () => screen.queryByRole('button', { name: 'Sugerir resposta' });
  expect(button()).not.toBeNull();
  type('Bom dia');
  await waitFor(() => expect(button()).toBeNull());
  // Enviada a mensagem, a caixa esvazia.
  fireEvent.keyDown(box, { key: 'Enter' });
  await waitFor(() => expect(button()).not.toBeNull());
});

it('as dicas dos botões são as do app, não as do navegador', async () => {
  await setup(true);
  for (const name of ['Documento', 'Emojis', 'Sugerir resposta', 'Gravar mensagem de voz'])
    expect(screen.getByRole('button', { name }).hasAttribute('title')).toBe(false);
  fireEvent.focus(screen.getByRole('button', { name: 'Emojis' }));
  expect((await screen.findByRole('tooltip')).textContent).toContain('Emojis');
});

it('o Adicionar traz os anexos, o Mais ações, o resto, e o alfinete põe e tira cada uma da barra', async () => {
  await setup();
  for (const name of ['Comandos', 'Resposta rápida'])
    expect(screen.queryByRole('button', { name })).toBeNull();
  const options = () => screen.getAllByRole('menuitem').map((item) => item.getAttribute('aria-label'));
  openMenu('Adicionar');
  await screen.findByRole('menuitem', { name: 'Documento' });
  expect(options()).toEqual(['Documento', 'Documento do Orvya', 'Fotos e vídeos', 'Áudio']);
  fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
  await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
  openMenu('Mais ações');
  await screen.findByRole('menuitem', { name: 'Comandos' });
  expect(options()).toEqual(['Comandos', 'Resposta rápida', 'Emojis', 'Enviar modelo']);
  const pin = (name: string) => screen.getByRole('button', { name, hidden: true });
  fireEvent.click(pin('Fixar Resposta rápida na barra'));
  fireEvent.click(pin('Tirar Emojis da barra'));
  // O menu segue aberto, e a escolha fica neste navegador.
  expect(screen.getByRole('menuitem', { name: 'Emojis' })).toBeTruthy();
  const inBar = (name: string) => document.querySelector(`[data-composer-area] [aria-label="${name}"]`);
  expect(inBar('Resposta rápida')).not.toBeNull();
  expect(inBar('Emojis')).toBeNull();
  expect(JSON.parse(localStorage.getItem('orvya.whatsapp.pins.reply')!)).toEqual([
    'attach',
    'suggest',
    'replies',
  ]);
});

it('anexa um documento do Orvya pelo Adicionar e manda o texto junto, sem passar o arquivo pelo navegador', async () => {
  const doc = (id: string, description: string, extra = {}) => ({
    id,
    description,
    kind: 'FILE',
    fileName: `${description}.pdf`,
    sizeBytes: 2048,
    ...extra,
  });
  vi.mocked(api.get).mockImplementation((async (path: string) =>
    path === '/documents'
      ? {
          items: [
            doc('d1', 'Procuração'),
            doc('d2', 'Pasta na nuvem', { kind: 'LINK', fileName: null, sizeBytes: null }),
          ],
        }
      : REPLIES) as never);
  const { box, type, post, sent } = await setup();
  type('Segue a procuração');
  openMenu('Adicionar');
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Documento do Orvya' }));
  // O link não tem arquivo para enviar.
  const link = await screen.findByRole('checkbox', { name: 'Selecionar Pasta na nuvem' });
  expect(link.hasAttribute('disabled')).toBe(true);
  fireEvent.click(screen.getByRole('checkbox', { name: 'Selecionar Procuração' }));
  fireEvent.click(screen.getByRole('button', { name: 'Escolher' }));
  await screen.findByRole('button', { name: 'Tirar Procuração.pdf' });
  fireEvent.keyDown(box, { key: 'Enter' });
  await waitFor(() =>
    expect(post).toHaveBeenCalledWith(
      '/whatsapp/conversations/conv1/document',
      expect.objectContaining({ documentId: 'd1', body: 'Segue a procuração' }),
    ),
  );
  expect(sent()).toHaveLength(0);
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Tirar Procuração.pdf' })).toBeNull());
});

it('editar uma resposta rápida fica na linha dela e não a escolhe', async () => {
  vi.mocked(api.get).mockResolvedValue([{ ...REPLIES[1], canEdit: true }] as never);
  const { type, onManageReplies, value } = await setup();
  type('/');
  const edit = await screen.findByRole('button', { name: 'Editar /endereco' });
  // Um fundo só, na linha inteira.
  expect(edit.closest('li')!.contains(screen.getByRole('option'))).toBe(true);
  expect(edit.closest('li')!.className).toContain('bg-action-hover');
  expect(screen.getByRole('option').className).not.toContain('bg-');
  fireEvent.click(edit);
  expect(onManageReplies).toHaveBeenCalledWith({ edit: expect.objectContaining({ id: 'r2' }) });
  expect(value()).toBe('/');
});

it('o lembrete chega à caixa já aberta, depois do que a pessoa escrevia, e não sai sozinho', async () => {
  const { type, value, sent } = await setup();
  type('Bom dia!');
  act(() => fillDraft('conv1', 'Lembrete de audiência'));
  expect(value()).toBe('Bom dia!\n\nLembrete de audiência');
  act(() => fillDraft('conv1', 'Lembrete de audiência'));
  expect(value()).toBe('Bom dia!\n\nLembrete de audiência');
  expect(sent()).toHaveLength(0);
});

it('a lista de respostas rápidas mostra o texto formatado, em uma linha e sem links', () => {
  const { container } = render(<FormattedLine text={'*Lembrete*\n> _amanhã_ em https://exemplo.com.br'} />);
  expect(container.textContent).toBe('Lembrete amanhã em https://exemplo.com.br');
  expect(container.querySelector('strong')!.textContent).toBe('Lembrete');
  expect(container.querySelector('em')!.textContent).toBe('amanhã');
  expect(container.querySelector('a')).toBeNull();
});

it('a cápsula formata a seleção e, de novo, tira a formatação', async () => {
  const { box, type, value, sent } = await setup();
  type('Traga o RG');
  expect(screen.queryByRole('toolbar', { name: 'Formatação' })).toBeNull();
  fireEvent.keyDown(box, { key: 'a', ctrlKey: true });
  fireEvent.click(await screen.findByRole('button', { name: 'Negrito' }));
  expect(value()).toBe('*Traga o RG*');
  // O trecho aparece em negrito, com os sinais à parte.
  expect(box.querySelector('.font-semibold')?.textContent).toBe('Traga o RG');
  expect(screen.getByRole('button', { name: 'Negrito' }).getAttribute('aria-pressed')).toBe('true');
  fireEvent.click(screen.getByRole('button', { name: 'Negrito' }));
  expect(value()).toBe('Traga o RG');
  fireEvent.keyDown(box, { key: 'i', ctrlKey: true });
  expect(value()).toBe('_Traga o RG_');
  fireEvent.keyDown(box, { key: 'Escape' });
  expect(screen.queryByRole('toolbar', { name: 'Formatação' })).toBeNull();
  fireEvent.keyDown(box, { key: 'Enter' });
  await waitFor(() => expect(sent()).toHaveLength(1));
  expect(sent()[0][1]).toMatchObject({ body: '_Traga o RG_' });
});

it('o texto formatado colado entra com os sinais do WhatsApp', async () => {
  const { type, value } = await setup();
  type('RG e CPF', '<p><b>RG</b> e <i>CPF</i></p>');
  expect(value()).toBe('*RG* e _CPF_');
});

it('Shift+Enter quebra a linha e continua a lista', async () => {
  const { box, type, value, sent } = await setup();
  type('1. RG');
  fireEvent.keyDown(box, { key: 'Enter', shiftKey: true });
  expect(value()).toBe('1. RG\n2. ');
  expect(sent()).toHaveLength(0);
});
