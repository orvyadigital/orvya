import { router, type Href } from 'expo-router';
import { Alert, StyleSheet } from 'react-native';
import { lastBody, LiveAnswer, messageBox, openAssistant, press, SEND, type } from '../dados/assistente';
import { fails, says, speech, startsListening, stopsListening } from '../dados/fala';
import { chooseFromMenus, openedMenus } from '../menu';
import { act, fireEvent, screen, server, waitFor } from '../telas';
import type { Mention } from '@/features/assistente/types';
import { pickDocuments, pickPhotos } from '@/lib/files';

jest.mock('@/lib/files', () => ({
  ...jest.requireActual('@/lib/files'),
  pickDocuments: jest.fn(async () => []),
  pickPhotos: jest.fn(async () => []),
  // O conteúdo só existe no aparelho.
  appendFile: (form: FormData, field: string, { name, mime }: { name: string; mime: string }) =>
    form.append(field, `${name} (${mime})`),
}));
jest.mock('@/features/assistente/readFile', () => ({
  isOnDevice: () => true,
  shrinkPhoto: jest.fn(async (photo: { size: number }) => ({ ...photo, size: 300_000 })),
}));

afterEach(() => jest.restoreAllMocks());

describe('caixa de mensagem', () => {
  const FOUND: Mention[] = [
    { type: 'matter', id: 'm1', label: 'Marina x Horizonte', sublabel: 'Processo' },
    { type: 'contact', id: 'c9', label: 'Marina Prates', sublabel: 'Cliente' },
  ];

  test('"@" busca no escritório e cita o registro escolhido', async () => {
    await openAssistant('/assistente/nova', {
      'GET /captain/chat/mentions': FOUND,
      [SEND]: () => new LiveAnswer().stream,
    });
    await screen.findByText('Minha semana');
    await type('Veja @marina');
    await fireEvent.press(await screen.findByLabelText('Marina Prates, Cliente'));
    expect(server.sent('GET /captain/chat/mentions').at(-1)!.query.get('q')).toBe('marina');
    expect(messageBox().props.value).toBe('Veja ');
    expect(screen.getByLabelText('Tirar Marina Prates')).toBeTruthy();
    await press('Enviar');
    await waitFor(() => expect(lastBody()).toMatchObject({ mentions: [{ type: 'contact', id: 'c9' }] }));
  });

  test('"/" escolhe a habilidade e abre a escolha do registro que ela pede', async () => {
    await openAssistant('/assistente/nova', {
      'GET /captain/chat/mentions': (request: { query: URLSearchParams }) =>
        FOUND.filter((item) => item.type === (request.query.get('type') ?? item.type)),
    });
    await screen.findByText('Minha semana');
    await type('/resu');
    expect(screen.queryByLabelText(/^Minha semana/)).toBeNull();
    await fireEvent.press(await screen.findByLabelText(/^Resumir processo, /));
    expect(messageBox().props.value).toBe('');
    expect(await screen.findByText('Citar um item do Orvya')).toBeTruthy();
    await fireEvent.press(await screen.findByLabelText('Marina x Horizonte, Processo'));
    expect(server.sent('GET /captain/chat/mentions').at(-1)!.query.get('type')).toBe('matter');
    expect(screen.getByLabelText('Tirar a habilidade Resumir processo')).toBeTruthy();
    expect(screen.getByLabelText('Tirar Marina x Horizonte')).toBeTruthy();
    expect(messageBox().props.placeholder).toBe('Cite o processo com @ e, se quiser, o foco do resumo');
  });

  test('busca sem resultado diz o que não achou, e a lista fecha pelo X', async () => {
    await openAssistant('/assistente/nova', { 'GET /captain/chat/mentions': [] });
    await screen.findByText('Minha semana');
    await type('@xis');
    expect(await screen.findByText('Nada encontrado com “xis”.')).toBeTruthy();
    await press('Fechar a lista');
    expect(screen.queryByText('Nada encontrado com “xis”.')).toBeNull();
    await type('');
    await type('/xis');
    expect(await screen.findByText('Nenhuma habilidade com “xis”.')).toBeTruthy();
  });

  test('a folha de habilidades não mostra nomes de serviços de fora', async () => {
    await openAssistant();
    await screen.findByText('Minha semana');
    chooseFromMenus('Habilidades');
    await press('Adicionar à mensagem');
    expect(
      await screen.findByText(
        'Envelope na assinatura digital com um documento do Orvya, um anexo ou a peça gerada aqui.',
      ),
    ).toBeTruthy();
    expect(screen.queryByText(/ODSign/)).toBeNull();
    expect(screen.getByText('Cálculos e organização')).toBeTruthy();
  });

  test('a análise profunda vale para a próxima pergunta e pode ser desligada', async () => {
    chooseFromMenus('Análise profunda', 'Análise profunda', 'Análise profunda');
    await openAssistant('/assistente/nova', { [SEND]: () => new LiveAnswer().stream });
    await screen.findByText('Minha semana');
    await press('Adicionar à mensagem');
    expect(await screen.findByLabelText('Desligar a análise profunda')).toBeTruthy();
    await press('Adicionar à mensagem');
    expect(openedMenus.map(({ selected }) => selected)).toEqual([undefined, 'Análise profunda']);
    expect(screen.queryByLabelText('Desligar a análise profunda')).toBeNull();
    await press('Adicionar à mensagem');
    await type('Analise o caso');
    await press('Enviar');
    await waitFor(() => expect(lastBody()).toMatchObject({ deep: true }));
    expect(screen.queryByLabelText('Desligar a análise profunda')).toBeNull();
  });

  test('anexa foto reduzida e arquivo, recusa o que não serve e manda os arquivos ao lado dos campos', async () => {
    chooseFromMenus('Fotos', 'Arquivos', 'Arquivos');
    const photo = { uri: 'file:///foto.jpg', name: 'foto.jpg', mime: 'image/jpeg', size: 6_000_000 };
    const pdf = { uri: 'file:///a.pdf', name: 'a.pdf', mime: 'application/pdf', size: 9_000_000 };
    jest.mocked(pickPhotos).mockResolvedValueOnce([photo]);
    jest
      .mocked(pickDocuments)
      .mockResolvedValueOnce([{ ...pdf, name: 'planilha.xlsx', mime: 'application/vnd.ms-excel' }])
      .mockResolvedValueOnce([pdf]);
    await openAssistant('/assistente/nova', { [SEND]: () => new LiveAnswer().stream });
    await screen.findByText('Minha semana');
    await press('Adicionar à mensagem');
    expect(await screen.findByLabelText('Tirar foto.jpg')).toBeTruthy();
    expect(openedMenus[0].options).toEqual([
      'Câmera',
      'Fotos',
      'Arquivos',
      'Processo ou cliente',
      'Habilidades',
      'Análise profunda',
    ]);
    await press('Adicionar à mensagem');
    expect(
      await screen.findByText(
        '«planilha.xlsx»: o Orvya IA lê imagens (PNG, JPEG, WebP, GIF), PDF e arquivos de texto.',
      ),
    ).toBeTruthy();
    await press('Adicionar à mensagem');
    await screen.findByLabelText('Tirar a.pdf');
    await press('Tirar foto.jpg');
    expect(screen.queryByLabelText('Tirar foto.jpg')).toBeNull();
    await press('Enviar');
    await waitFor(() => expect(lastBody()).toBeInstanceOf(FormData));
    const form = lastBody() as FormData;
    expect(JSON.parse(String(form.get('payload')))).toEqual({
      chatId: null,
      content: '',
      mentions: [],
      skill: null,
    });
    expect(form.getAll('files')).toEqual(['a.pdf (application/pdf)']);
    expect(await screen.findByLabelText(/^Arquivo anexado: a\.pdf, PDF/)).toBeTruthy();
  });

  test('o texto fica na largura toda, acima do "+", do microfone e do enviar', async () => {
    await openAssistant();
    await screen.findByText('Minha semana');
    expect(messageBox().props.placeholder).toBe('Pergunte ao Orvya IA');
    expect(StyleSheet.flatten(messageBox().props.style).marginHorizontal ?? 0).toBe(0);
    for (const label of ['Adicionar à mensagem', 'Falar', 'Enviar'])
      expect(screen.getByLabelText(label)).toBeTruthy();
  });

  test('o texto que passa do limite fica inteiro na caixa, com o aviso, e não é enviado', async () => {
    await openAssistant();
    await screen.findByText('Minha semana');
    const long = 'a'.repeat(8_001);
    await type(long);
    expect(messageBox().props.maxLength).toBeUndefined();
    expect(messageBox().props.value).toBe(long);
    expect(screen.getByText(/^O texto tem 8\.001 caracteres; o limite é 8\.000\./)).toBeTruthy();
    expect(screen.getByLabelText('Enviar')).toBeDisabled();
    await type('Resuma os prazos');
    expect(screen.queryByText(/^O texto tem/)).toBeNull();
    expect(screen.getByLabelText('Enviar')).toBeEnabled();
  });

  test('o que foi escrito volta quando a pessoa reabre a conversa nova', async () => {
    await openAssistant();
    await screen.findByText('Minha semana');
    await type('Rascunho da pergunta');
    await act(async () => router.replace('/perfil'));
    expect(screen.queryByLabelText('Mensagem para o Orvya IA')).toBeNull();
    await act(async () => router.replace('/assistente/nova' as Href));
    expect((await screen.findByLabelText('Mensagem para o Orvya IA')).props.value).toBe(
      'Rascunho da pergunta',
    );
  });
});

describe('voz', () => {
  beforeEach(() => jest.clearAllMocks());

  test('o que a pessoa diz aparece na caixa e, com o visto, fica nela para conferir', async () => {
    await openAssistant();
    await screen.findByText('Minha semana');
    await type('Veja');
    await press('Falar');
    await startsListening();
    await says('quais prazos');
    expect(screen.getByText('Veja quais prazos')).toBeTruthy();
    await says('quais prazos vencem hoje', true);
    await press('Pôr na caixa');
    expect(speech.stop).toHaveBeenCalled();
    await stopsListening();
    expect(messageBox().props.value).toBe('Veja quais prazos vencem hoje');
  });

  test('envia o que foi dito, com as últimas palavras, que chegam depois de parar', async () => {
    await openAssistant('/assistente/nova', { [SEND]: () => new LiveAnswer().stream });
    await screen.findByText('Minha semana');
    await press('Falar');
    await startsListening();
    await says('Resuma a minha', true);
    await press('Enviar o que eu disse');
    await says('semana', true);
    await stopsListening();
    await waitFor(() => expect(lastBody()).toMatchObject({ content: 'Resuma a minha semana' }));
    expect(messageBox().props.value).toBe('');
  });

  test('sem dizer nada, o que já estava escrito é enviado e sai da caixa', async () => {
    await openAssistant('/assistente/nova', { [SEND]: () => new LiveAnswer().stream });
    await screen.findByText('Minha semana');
    await type('Resuma o processo');
    await press('Falar');
    await startsListening();
    await press('Enviar o que eu disse');
    await stopsListening();
    await waitFor(() => expect(lastBody()).toMatchObject({ content: 'Resuma o processo' }));
    expect(messageBox().props.value).toBe('');
  });

  test('descartar solta o microfone e deixa a caixa como estava', async () => {
    await openAssistant();
    await screen.findByText('Minha semana');
    await type('Rascunho');
    await press('Falar');
    await startsListening();
    await says('nada disso');
    await press('Descartar a gravação');
    expect(speech.abort).toHaveBeenCalled();
    expect(messageBox().props.value).toBe('Rascunho');
  });

  test('pelo microfone do botão flutuante, a conversa abre gravando', async () => {
    await openAssistant('/assistente/nova?ditar=1');
    expect(await screen.findByLabelText('Descartar a gravação')).toBeTruthy();
    await startsListening();
    expect(await screen.findByText('Pode falar…')).toBeTruthy();
  });

  test('sem o português instalado no aparelho, tenta o serviço do sistema; sem ele, avisa', async () => {
    await openAssistant();
    await screen.findByText('Minha semana');
    await press('Falar');
    await waitFor(() => expect(speech.start).toHaveBeenCalledTimes(1));
    expect(speech.start.mock.calls[0][0].requiresOnDeviceRecognition).toBe(true);
    await fails('language-not-supported');
    await waitFor(() => expect(speech.start).toHaveBeenCalledTimes(2));
    expect(speech.start.mock.calls[1][0].requiresOnDeviceRecognition).toBe(false);
    await fails('language-not-supported');
    expect(await screen.findByText(/não reconhece fala em português/)).toBeTruthy();
    expect(messageBox()).toBeTruthy();
  });

  test('sem permissão, explica onde liberar e não grava', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    speech.getPermissionsAsync.mockResolvedValueOnce({ granted: false });
    speech.requestPermissionsAsync.mockResolvedValueOnce({ granted: false });
    await openAssistant();
    await screen.findByText('Minha semana');
    await press('Falar');
    await waitFor(() => expect(alert).toHaveBeenCalled());
    expect(alert.mock.calls[0][0]).toBe('Microfone sem permissão');
    expect(speech.start).not.toHaveBeenCalled();
    expect(messageBox()).toBeTruthy();
  });
});
