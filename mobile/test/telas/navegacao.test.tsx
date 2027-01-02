import { renderRouter } from 'expo-router/testing-library';
import { useState } from 'react';
import { Alert, ScrollView, Text } from 'react-native';
import { State } from 'react-native-gesture-handler';
import { fireGestureHandler, getByGestureTestId } from 'react-native-gesture-handler/jest-utils';
import * as AppRoot from '@/app/_layout';
import OpeningScreen from '@/app/index';
import WelcomeScreen from '@/app/boas-vindas';
import SignInScreen from '@/app/entrar';
import * as AppStack from '@/app/(app)/_layout';
import * as AppTabs from '@/app/(app)/(abas)/_layout';
import { TabHeader } from '@/components/Screen';
import { useFloatingScroll } from '@/components/FloatingSpace';
import { useUnsavedGuard } from '@/components/FormScreen';
import { useHeaderLeft } from '@/components/Header';
import { useHiddenTabBar } from '@/components/TabBar';
import { AssistantScreen } from '@/features/assistente/AssistantScreen';
import { api } from '@/lib/api';
import { openHref } from '@/lib/links';
import { goBack, useTabPress } from '@/lib/navigation';
import { secureStore } from '@/lib/secure-store';
import { storage } from '@/lib/storage';
import { CONFIG, messageBox, status } from '../dados/assistente';
import {
  act,
  fireEvent,
  ME,
  onTablet,
  person,
  Refusal,
  screen,
  server,
  testRouter,
  waitFor,
  within,
} from '../telas';

jest.mock('expo-network', () => ({ addNetworkStateListener: () => ({ remove: () => undefined }) }));
jest.mock('@/features/notificacoes/AppBackground', () => ({ AppBackground: () => null }));

const Blank = () => null;
/** Um processo com uma nota por salvar. */
function Matter() {
  const [dirty, setDirty] = useState(false);
  useUnsavedGuard(dirty);
  return <Text onPress={() => setDirty(true)}>Escrever uma nota</Text>;
}
/** Diz se a tela tem, ou não, o botão de voltar. */
const Consultations = () => {
  const left = useHeaderLeft();
  return <Text>{left?.({}) === null ? 'Sem voltar' : 'Com voltar'}</Text>;
};
/** Uma aba que rola. */
function Processes() {
  const scrolled = useFloatingScroll();
  return <ScrollView testID="lista-de-processos" onScroll={scrolled} />;
}
const Search = () => (
  <>
    <Text onPress={goBack}>Voltar da pesquisa</Text>
    <Text onPress={() => openHref('/processos')}>Abrir um aviso</Text>
  </>
);

/** Aba que troca a barra de abas pela própria enquanto a pessoa escolhe vários itens. */
function Publications() {
  const [selecting, setSelecting] = useState(false);
  useHiddenTabBar(selecting);
  return <Text onPress={() => setSelecting(!selecting)}>{selecting ? 'Cancelar' : 'Selecionar'}</Text>;
}

/** A tela inicial, com o cabeçalho de verdade e uma escolha da pessoa, como os filtros da Agenda. */
function Agenda() {
  const [filter, setFilter] = useState('todos');
  const [taps, setTaps] = useState(0);
  useTabPress('agenda', () => setTaps(taps + 1));
  return (
    <>
      <TabHeader title="Título da Agenda" />
      <Text>{`Toques na aba: ${taps}`}</Text>
      <Text onPress={() => setFilter('Carla')}>{`Responsável: ${filter}`}</Text>
    </>
  );
}

/** A barra mede a própria largura para posicionar a marca da aba. */
const showBar = async () =>
  fireEvent(await screen.findByLabelText(/^Agenda, aba/), 'layout', {
    nativeEvent: { layout: { width: 360, height: 62, x: 0, y: 0 } },
  });

/** Arrasta a tela a partir da borda, até `x`, e solta com essa velocidade. */
const drag = (x: number, velocityX: number) =>
  act(async () =>
    fireGestureHandler(getByGestureTestId('menu-lateral') as never, [
      { state: State.BEGAN, translationX: 0 },
      { state: State.ACTIVE, translationX: 20 },
      { state: State.ACTIVE, translationX: x },
      { state: State.END, translationX: x, velocityX },
    ]),
  );

/** Um escritório com o WhatsApp no plano e um número conectado. */
const WITH_WHATSAPP = person({ features: { ...ME.features, whatsapp: true } });
const summary = { connections: [{ id: 'n1' }], unread: 3, mine: 0, unassigned: 0, lists: [] };

/** O app com a raiz, a pilha e as abas de verdade, e as telas das abas em branco. */
async function openTabs(received: number, me = ME, answers: Record<string, unknown> = {}) {
  server.on({
    'GET /auth/me': me,
    'GET /public/settings': { googleLoginEnabled: false },
    'GET /alerts/counts': { unread: 0 },
    'GET /publications/counts': { RECEIVED: received },
    'GET /captain/status': { available: false },
    ...answers,
  });
  storage.set('instalado', true);
  await secureStore.set('sessao', 'sessao-ficticia-para-os-testes-123');
  await renderRouter(
    {
      _layout: AppRoot as never,
      index: OpeningScreen,
      'boas-vindas': WelcomeScreen,
      entrar: SignInScreen,
      'acesso-restrito': Blank,
      'recuperar-senha': Blank,
      '(app)/_layout': AppStack as never,
      '(app)/(abas)/_layout': AppTabs as never,
      '(app)/(abas)/agenda': Agenda,
      '(app)/(abas)/contatos': Blank,
      '(app)/(abas)/processos': Processes,
      '(app)/(abas)/publicacoes': Publications,
      '(app)/(abas)/conversas': Blank,
      '(app)/assistente/nova': AssistantScreen,
      '(app)/assistente/conversas': Blank,
      '(app)/(cheia)/prazos': Blank,
      '(app)/busca': Search,
      '(app)/configuracoes': Blank,
      '(app)/notificacoes': Blank,
      '(app)/perfil/index': Blank,
      '(app)/atendimentos/index': Consultations,
      '(app)/contatos/(folha)/novo': Blank,
      '(app)/processos/[id]': Matter,
    },
    { initialUrl: '/' },
  );
  await waitFor(() => expect(screen).toHavePathname('/agenda'));
}

test('o app abre na Agenda, e as abas têm nome e posição em português', async () => {
  await openTabs(12);
  await showBar();
  expect(await screen.findByLabelText('Publicações, 12 a tratar, aba 4 de 4')).toBeTruthy();
  expect(screen.getByText('12')).toBeTruthy();
  expect(screen.getByLabelText('Agenda, aba 1 de 4')).toBeSelected();
  await fireEvent.press(screen.getByLabelText('Processos, aba 3 de 4'));
  expect(screen).toHavePathname('/processos');
  expect(server.missing).toEqual([]);
});

test('a barra de abas dá lugar à barra da seleção e volta depois', async () => {
  await openTabs(0);
  await testRouter.push('/publicacoes');
  expect(await screen.findByLabelText('Agenda, aba 1 de 4')).toBeTruthy();
  await fireEvent.press(screen.getByText('Selecionar'));
  expect(screen.queryByLabelText('Agenda, aba 1 de 4')).toBeNull();
  await fireEvent.press(screen.getByText('Cancelar'));
  expect(screen.getByLabelText('Agenda, aba 1 de 4')).toBeTruthy();
});

test('sem publicações no plano, a aba some e nada é pedido ao servidor', async () => {
  await openTabs(12, person({ features: { ...ME.features, publications: false } }));
  expect(await screen.findByLabelText('Processos, aba 3 de 3')).toBeTruthy();
  expect(screen.queryByText('Publicações')).toBeNull();
  expect(server.sent('GET /publications/counts')).toEqual([]);
});

describe('Conversas do WhatsApp na barra', () => {
  test('é a última aba e mostra as não lidas', async () => {
    await openTabs(0, WITH_WHATSAPP, { 'GET /whatsapp/summary': summary });
    await showBar();
    await fireEvent.press(await screen.findByLabelText('Conversas, 3 conversas não lidas, aba 5 de 5'));
    expect(screen).toHavePathname('/conversas');
    expect(server.missing).toEqual([]);
  });

  test.each([
    ['aparece para quem pode conectar um', true],
    ['não aparece para o resto da equipe', false],
  ])('sem número conectado, %s', async (_, isAdmin) => {
    await openTabs(0, person({ features: WITH_WHATSAPP.features, membership: { isAdmin } }), {
      'GET /whatsapp/summary': { ...summary, connections: [], unread: 0 },
    });
    await showBar();
    // O aparelho guarda a resposta assim que ela chega: antes disso, ainda valeria a do teste anterior.
    await waitFor(() => expect(storage.get('conversas-do-escritorio')).toBe(isAdmin ? ME.tenant!.id : null));
    expect(screen.queryAllByLabelText(/^Conversas, aba/)).toHaveLength(isAdmin ? 1 : 0);
  });

  test('até o servidor responder, vale a última resposta para este escritório', async () => {
    storage.set('conversas-do-escritorio', ME.tenant!.id);
    await openTabs(0, WITH_WHATSAPP, { 'GET /whatsapp/summary': () => new Promise(() => undefined) });
    await showBar();
    expect(screen.getByLabelText('Conversas, aba 5 de 5')).toBeTruthy();
  });
});

describe('o botão flutuante do Orvya IA', () => {
  const HAS_IT = { 'GET /captain/status': status(), 'GET /captain/chat/config': CONFIG };
  const MIC = 'Falar com o Orvya IA';

  test('fica fora da barra e abre uma conversa nova', async () => {
    await openTabs(0, ME, HAS_IT);
    await fireEvent.press(await screen.findByLabelText('Abrir o Orvya IA'));
    expect(screen.queryByLabelText(/^Orvya IA, aba/)).toBeNull();
    expect(screen).toHavePathname('/assistente/nova');
    expect(messageBox()).toBeTruthy();
    expect(server.missing).toEqual([]);
  });

  test('ao rolar, sobra só o emblema; de volta ao começo, ele abre de novo', async () => {
    await openTabs(0, ME, HAS_IT);
    await testRouter.push('/processos');
    expect(await screen.findByLabelText(MIC)).toBeTruthy();
    const scroll = (y: number) =>
      fireEvent.scroll(screen.getByTestId('lista-de-processos'), {
        nativeEvent: { contentOffset: { x: 0, y } },
      });
    await scroll(80);
    expect(screen.queryByLabelText(MIC)).toBeNull();
    expect(screen.getByLabelText('Abrir o Orvya IA')).toBeTruthy();
    await scroll(0);
    expect(screen.getByLabelText(MIC)).toBeTruthy();
  });

  test('dá lugar à barra da seleção', async () => {
    await openTabs(0, ME, HAS_IT);
    await testRouter.push('/publicacoes');
    expect(await screen.findByLabelText('Abrir o Orvya IA')).toBeTruthy();
    await fireEvent.press(screen.getByText('Selecionar'));
    expect(screen.queryByLabelText('Abrir o Orvya IA')).toBeNull();
  });

  test('sem o Orvya IA no escritório, não aparece', async () => {
    await openTabs(0);
    await waitFor(() => expect(storage.get('assistente-do-escritorio')).toBeNull());
    expect(screen.queryByLabelText('Abrir o Orvya IA')).toBeNull();
  });

  test('até o servidor responder, vale a última resposta para este escritório', async () => {
    storage.set('assistente-do-escritorio', ME.tenant!.id);
    await openTabs(0, ME, { 'GET /captain/status': () => new Promise(() => undefined) });
    expect(await screen.findByLabelText('Abrir o Orvya IA')).toBeTruthy();
  });
});

describe('menu lateral', () => {
  test('marca a aba atual e troca de aba', async () => {
    await openTabs(12);
    await fireEvent.press(await screen.findByLabelText('Abrir o menu'));
    expect(await screen.findByLabelText('Agenda')).toBeSelected();
    expect(screen.getByLabelText('Publicações, 12 a tratar')).not.toBeSelected();
    await fireEvent.press(screen.getByLabelText('Processos'));
    expect(screen).toHavePathname('/processos');
    await waitFor(() => expect(screen.queryByText('Atendimentos')).toBeNull());
  });

  test('a pesquisa cresce de dentro do menu e, na volta, ele continua aberto', async () => {
    await openTabs(0);
    await fireEvent.press(await screen.findByLabelText('Abrir o menu'));
    await fireEvent.press(await screen.findByLabelText('Pesquisar no escritório'));
    expect(screen).toHavePathname('/busca');
    await fireEvent.press(await screen.findByText('Voltar da pesquisa'));
    expect(screen).toHavePathname('/agenda');
    expect(screen.getByText('Atendimentos')).toBeTruthy();
    // Da pesquisa para outra aba, ele não fica aberto por cima dela.
    await fireEvent.press(screen.getByLabelText('Pesquisar no escritório'));
    await fireEvent.press(await screen.findByText('Abrir um aviso'));
    expect(screen).toHavePathname('/processos');
    await waitFor(() => expect(screen.queryByText('Atendimentos')).toBeNull());
  });

  test('abre pelo botão, tira a tela do alcance do VoiceOver e fecha tocando nela', async () => {
    await openTabs(0);
    expect(screen.queryByText('Atendimentos')).toBeNull();
    await fireEvent.press(await screen.findByLabelText('Abrir o menu'));
    expect(await screen.findByText('Atendimentos')).toBeTruthy();
    expect(screen.queryByText('Título da Agenda')).toBeNull();
    await fireEvent.press(screen.getByLabelText('Fechar o menu'));
    await waitFor(() => expect(screen.queryByText('Atendimentos')).toBeNull());
    expect(screen.getByText('Título da Agenda')).toBeTruthy();
  });

  test('puxar da borda abre, e a escolha leva à tela e recolhe o menu', async () => {
    await openTabs(0);
    await drag(260, 300);
    await fireEvent.press(await screen.findByText('Atendimentos'));
    expect(screen).toHavePathname('/atendimentos');
    await testRouter.back();
    expect(screen).toHavePathname('/agenda');
    await waitFor(() => expect(screen.queryByText('Atendimentos')).toBeNull());
  });

  test('puxar pouco não abre', async () => {
    await openTabs(0);
    await drag(60, 0);
    expect(screen.queryByText('Atendimentos')).toBeNull();
  });
});

describe('no iPad deitado, com o menu fixo ao lado da tela', () => {
  beforeEach(() => onTablet());
  const menu = () => within(screen.getByTestId('menu-fixo'));
  const backOf = () => screen.queryByText('Com voltar');

  test('ele tem todas as abas, no lugar da barra de baixo, e nada para abrir', async () => {
    await openTabs(12, ME, { 'GET /captain/status': status(), 'GET /captain/chat/config': CONFIG });
    expect(await menu().findByLabelText('Orvya IA')).toBeTruthy();
    expect(
      menu()
        .getAllByRole('button')
        .map(({ props }) => props.accessibilityLabel),
    ).toEqual([
      'Meu perfil',
      'Assinatura digital',
      'Agenda',
      'Kanban',
      'Contatos',
      'Processos',
      'Atendimentos',
      'Financeiro',
      'Cobranças',
      'Documentos',
      'Publicações, 12 a tratar',
      'Orvya IA',
      'Configurações',
      'Notificações',
    ]);
    expect(screen.queryByLabelText(/aba 1 de/)).toBeNull();
    expect(screen.queryByLabelText('Abrir o menu')).toBeNull();
    await fireEvent.press(menu().getByLabelText('Meu perfil'));
    expect(screen).toHavePathname('/perfil');
    expect(menu().getByLabelText('Meu perfil')).toBeSelected();
  });

  test('marca a área aberta, e escolher outra troca a tela, sem empilhar', async () => {
    await openTabs(0);
    expect(menu().getByLabelText('Agenda')).toBeSelected();
    await fireEvent.press(menu().getByLabelText('Atendimentos'));
    expect(screen).toHavePathname('/atendimentos');
    expect(menu().getByLabelText('Atendimentos')).toBeSelected();
    // Tocar na área já aberta não abre outra.
    await fireEvent.press(menu().getByLabelText('Atendimentos'));
    await fireEvent.press(menu().getByLabelText('Configurações'));
    expect(screen).toHavePathname('/configuracoes');
    expect(menu().getByLabelText('Atendimentos')).not.toBeSelected();
    await testRouter.back();
    expect(screen).toHavePathname('/agenda');
  });

  test('só a área escolhida no menu fica sem o botão de voltar', async () => {
    await openTabs(0);
    await fireEvent.press(menu().getByLabelText('Atendimentos'));
    expect(backOf()).toBeNull();
    // Aberta de dentro de um registro, a área tem para onde voltar.
    await testRouter.push('/processos/p1');
    await testRouter.push('/atendimentos');
    expect(backOf()).toBeTruthy();
  });

  test('com algo por salvar na tela, pergunta antes de trocar de área', async () => {
    const answers: string[] = [];
    let answer = 'Continuar editando';
    jest.spyOn(Alert, 'alert').mockImplementation((title, _message, buttons = []) => {
      answers.push(String(title));
      buttons.find(({ text }) => text === answer)?.onPress?.();
    });
    await openTabs(0);
    await testRouter.push('/processos/p1');
    await fireEvent.press(await screen.findByText('Escrever uma nota'));
    await fireEvent.press(menu().getByLabelText('Atendimentos'));
    expect(screen).toHavePathname('/processos/p1');
    answer = 'Descartar alterações';
    await fireEvent.press(menu().getByLabelText('Atendimentos'));
    await waitFor(() => expect(screen).toHavePathname('/atendimentos'));
    expect(answers).toEqual(['Descartar alterações?', 'Descartar alterações?']);
    jest.restoreAllMocks();
  });

  test('escolher a aba no menu vale como tocar nela', async () => {
    await openTabs(0);
    expect(screen.getByText('Toques na aba: 0')).toBeTruthy();
    await fireEvent.press(menu().getByLabelText('Agenda'));
    expect(screen.getByText('Toques na aba: 1')).toBeTruthy();
  });

  test('um registro aberto continua na área dele, e a pesquisa abre ao lado', async () => {
    await openTabs(0);
    await testRouter.push('/processos/p1');
    expect(menu().getByLabelText('Processos')).toBeSelected();
    await fireEvent.press(menu().getByLabelText('Pesquisar no escritório'));
    expect(screen).toHavePathname('/busca');
    await testRouter.back();
    expect(screen).toHavePathname('/agenda');
  });
});

test('no iPad em pé, valem a barra de baixo e o menu que se abre', async () => {
  onTablet(834);
  await openTabs(0);
  expect(screen.queryByTestId('menu-fixo')).toBeNull();
  expect(await screen.findByLabelText('Abrir o menu')).toBeTruthy();
  expect(screen.getByLabelText('Agenda, aba 1 de 4')).toBeTruthy();
});

test('o formulário não tem botão na barra: fecha arrastando e, com o VoiceOver, pelo gesto de sair', async () => {
  await openTabs(0);
  await testRouter.push('/contatos/novo');
  expect(screen.queryByLabelText('Voltar')).toBeNull();
  expect(screen.queryByText('Cancelar')).toBeNull();
  await fireEvent(screen.getByTestId('folha'), 'accessibilityEscape');
  expect(screen).toHavePathname('/agenda');
});

test('por cima de uma folha ou da tela inteira, a tela comum ganha o botão Fechar', async () => {
  await openTabs(0);
  await testRouter.push('/processos/p1');
  expect(screen.queryByText('Fechar')).toBeNull();
  for (const modal of ['/contatos/novo', '/prazos'] as const) {
    await testRouter.dismissAll();
    await testRouter.push(modal);
    expect(screen.queryByText('Fechar')).toBeNull();
    await testRouter.push('/processos/p1');
    await fireEvent.press(await screen.findByText('Fechar'));
    expect(screen).toHavePathname(modal);
  }
});

describe('troca de escritório', () => {
  const inSilva = {
    ...ME,
    memberships: [
      ...ME.memberships,
      { tenantId: 't-lima', tenantName: 'Lima Advocacia', tenantStatus: 'ACTIVE' as const },
    ],
  };
  const inLima = { ...inSilva, tenant: { ...ME.tenant!, id: 't-lima', name: 'Lima Advocacia' } };

  test('volta à Agenda, e as abas não guardam as escolhas do escritório anterior', async () => {
    await openTabs(0, inSilva);
    server.on({ 'POST /auth/switch-tenant': () => server.on({ 'GET /auth/me': inLima }) });
    await fireEvent.press(await screen.findByText('Responsável: todos'));
    expect(screen.getByText('Responsável: Carla')).toBeTruthy();
    await fireEvent.press(await screen.findByLabelText('Abrir o menu'));
    await fireEvent.press(await screen.findByText('Trocar de escritório'));
    await fireEvent.press(await screen.findByText('Lima Advocacia'));
    expect(await screen.findByText('Escritório alterado.')).toBeTruthy();
    expect(screen).toHavePathname('/agenda');
    expect(await screen.findByText('Responsável: todos')).toBeTruthy();
  });

  test('com algo por salvar ao lado do menu fixo, pergunta antes', async () => {
    let answer = 'Continuar editando';
    jest.spyOn(Alert, 'alert').mockImplementation((_title, _message, buttons = []) => {
      buttons.find(({ text }) => text === answer)?.onPress?.();
    });
    const change = async () => {
      const menu = within(screen.getByTestId('menu-fixo'));
      await fireEvent.press(menu.getByLabelText('Trocar de escritório'));
      await fireEvent.press(await screen.findByText('Lima Advocacia'));
    };
    onTablet();
    await openTabs(0, inSilva);
    server.on({ 'POST /auth/switch-tenant': () => server.on({ 'GET /auth/me': inLima }) });
    await testRouter.push('/processos/p1');
    await fireEvent.press(await screen.findByText('Escrever uma nota'));
    await change();
    await waitFor(() => expect(Alert.alert).toHaveBeenCalledTimes(1));
    expect(server.sent('POST /auth/switch-tenant')).toEqual([]);
    expect(screen).toHavePathname('/processos/p1');
    answer = 'Descartar alterações';
    await change();
    expect(await screen.findByText('Escritório alterado.')).toBeTruthy();
    await waitFor(() => expect(screen).toHavePathname('/agenda'));
    jest.restoreAllMocks();
  });

  test('quando o acesso muda sozinho, o detalhe aberto do escritório anterior também fecha', async () => {
    await openTabs(0, inSilva);
    await testRouter.push('/processos/p1');
    server.on({
      'GET /matters/p1': new Refusal(409, 'SESSION_CONTEXT_CHANGED'),
      'GET /auth/me': inLima,
    });
    await act(async () => void (await api.get('/matters/p1').catch(() => undefined)));
    await waitFor(() => expect(screen).toHavePathname('/agenda'));
    expect(testRouter.canGoBack()).toBe(false);
  });
});
