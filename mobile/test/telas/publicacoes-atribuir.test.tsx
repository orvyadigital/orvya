import { router, Stack, type Href } from 'expo-router';
import type { ComponentType } from 'react';
import {
  analysis,
  answerAlert,
  ASSISTANT_ON,
  counts,
  DEADLINE,
  detail,
  HEARING,
  MATTER,
  MEMBERS,
  page,
  publication,
  searches,
  TEXT,
} from '../dados/publicacoes';
import {
  act,
  fireEvent,
  openScreen,
  person,
  Refusal,
  screen,
  server,
  swipeDown,
  waitFor,
  type ServerRequest,
} from '../telas';
import { AssignScreen } from '@/features/publicacoes/AssignScreen';
import { PublicationScreen } from '@/features/publicacoes/PublicationScreen';
import { PublicationsScreen } from '@/features/publicacoes/PublicationsScreen';
import type { PublicationDetail } from '@/features/publicacoes/types';
import type { Me } from '@/lib/me';

const FORM = '/publicacoes/pub-1/atribuir';
const OTHER = { id: 'p2', label: 'Loja Central x Otávio Lemos', sublabel: null };
/** O mesmo prazo, no processo em que ele corre em dias corridos. */
const RUNNING = {
  ...DEADLINE,
  dueDate: '2027-02-05',
  reason: 'Publicação menciona "prazo de 15 dias", contados em dias corridos.',
};

const open = async (
  changes: Partial<PublicationDetail> = {},
  answers: Record<string, unknown> = {},
  { me, query = '' }: { me?: Me; query?: string } = {},
) => {
  await openScreen(
    '/publicacoes/pub-1',
    { _layout: Stack as ComponentType, 'publicacoes/[id]/atribuir': AssignScreen },
    {
      'GET /publications/pub-1': detail(changes),
      'GET /publications/:id/suggestions': { suggestions: [DEADLINE, HEARING] },
      'GET /lookups/members': MEMBERS,
      'GET /workflows': [{ id: 'w1', title: 'Contestação', stepCount: 4, steps: [] }],
      'GET /captain/status': { available: false },
      'POST /publications/pub-1/assign': { ...detail({ status: 'ASSIGNED' }), createdActivities: [{}, {}] },
      ...answers,
    },
    { me, others: ['publicacoes/[id]/index'] },
  );
  await act(async () => router.push(`${FORM}${query}` as Href));
};

const button = (name: string | RegExp) => screen.queryByRole('button', { name });
const press = (name: string | RegExp) => fireEvent.press(screen.getByRole('button', { name }));
const save = () => press('Salvar e concluir');
const ready = () => screen.findByText('Atividades sugeridas');
const sent = () => server.sent('POST /publications/pub-1/assign')[0]?.body;
const chooseMatter = async (label: string) => {
  await press('Processo, obrigatório');
  await fireEvent.press(await screen.findByText(label));
};
/** Resposta que só chega quando o teste quer. */
const later = () => {
  let arrive = () => {};
  const arrived = new Promise<void>((resolve) => {
    arrive = resolve;
  });
  return { arrived, arrive: () => act(async () => arrive()) };
};

afterEach(() => jest.restoreAllMocks());

test('traz o processo e as sugestões prontos, cria só as marcadas e volta à publicação', async () => {
  await open({ matterSuggestion: MATTER });
  await ready();
  expect(screen.getByText(/^Intimação: fica a parte autora/)).toBeTruthy();
  expect(screen.getByText('Marina Prates x Banco Aurora S.A.')).toBeTruthy();
  expect(screen.getByText('Prazo · Vence em 12/02/2027')).toBeTruthy();
  expect(screen.getByText('Audiência · 18/03/2027 às 14:30')).toBeTruthy();
  // O modo de contar o prazo aparece inteiro, para conferência.
  expect(screen.getByText(DEADLINE.reason!)).toBeTruthy();
  await fireEvent.press(screen.getByRole('checkbox', { name: 'Criar Audiência de conciliação' }));
  await save();
  await waitFor(() => expect(screen).toHavePathname('/publicacoes/pub-1'));
  expect(sent()).toEqual({
    matterId: 'p1',
    createActivities: [
      {
        type: 'DEADLINE',
        title: 'Prazo para réplica',
        responsibleId: 'u-carla',
        dueDate: '2027-02-12',
        startAt: null,
      },
    ],
    workflowId: null,
  });
  expect(screen.getByText('2 atividades criadas e publicação concluída.')).toBeTruthy();
  expect(server.missing).toEqual([]);
});

test('o processo é obrigatório; sem atividades também dá para concluir', async () => {
  await open(
    {},
    {
      'GET /publications/:id/suggestions': { suggestions: [] },
      'GET /suggest': [OTHER],
      'POST /publications/pub-1/assign': { ...detail({ status: 'ASSIGNED' }), createdActivities: [] },
    },
  );
  await ready();
  expect(screen.getByText('Nenhum prazo ou audiência encontrado no texto.')).toBeTruthy();
  await save();
  expect(await screen.findByText('Selecione o processo')).toBeTruthy();
  expect(sent()).toBeUndefined();
  await chooseMatter(OTHER.label);
  await waitFor(() => expect(button('Salvar e concluir')).toBeEnabled());
  await save();
  expect(await screen.findByText('Publicação concluída no processo.')).toBeTruthy();
  expect(sent()).toEqual({ matterId: 'p2', createActivities: [], workflowId: null });
});

test('escolhido outro processo, as datas são as dele, e salvar espera por elas', async () => {
  const { arrived, arrive } = later();
  await open(
    { matter: MATTER },
    {
      'GET /publications/:id/suggestions': async ({ query }: ServerRequest) => {
        if (query.get('matterId') !== 'p2') return { suggestions: [DEADLINE, HEARING] };
        await arrived;
        return { suggestions: [RUNNING, HEARING] };
      },
      'GET /suggest': [OTHER, { id: MATTER.id, label: MATTER.label, sublabel: null }],
    },
  );
  await ready();
  await fireEvent.press(screen.getByRole('checkbox', { name: 'Criar Audiência de conciliação' }));
  await chooseMatter(OTHER.label);
  expect(await screen.findByText('Recalculando as datas para o processo escolhido…')).toBeTruthy();
  expect(button('Salvar e concluir')).toBeDisabled();
  await arrive();
  expect(await screen.findByText('Prazo · Vence em 05/02/2027')).toBeTruthy();
  expect(screen.getByText(RUNNING.reason)).toBeTruthy();

  // De volta ao processo da publicação, as datas também voltam.
  await chooseMatter(MATTER.label);
  expect(await screen.findByText('Prazo · Vence em 12/02/2027')).toBeTruthy();
  await chooseMatter(OTHER.label);
  expect(await screen.findByText('Prazo · Vence em 05/02/2027')).toBeTruthy();
  await save();
  await waitFor(() => expect(sent()).toBeDefined());
  // A audiência desmarcada continua desmarcada.
  expect(sent()).toMatchObject({
    matterId: 'p2',
    createActivities: [{ type: 'DEADLINE', dueDate: '2027-02-05' }],
  });
});

test('sem conseguir recalcular, avisa que as datas são do processo anterior e deixa tentar de novo', async () => {
  let failing = true;
  await open(
    { matter: MATTER },
    {
      'GET /publications/:id/suggestions': ({ query }: ServerRequest) => {
        if (query.get('matterId') !== 'p2') return { suggestions: [DEADLINE] };
        return failing ? new Refusal(500, 'ERRO', 'Falha interna.') : { suggestions: [RUNNING] };
      },
      'GET /suggest': [OTHER],
    },
  );
  await ready();
  await chooseMatter(OTHER.label);
  const warning = 'Não foi possível recalcular: as datas abaixo são do processo anterior';
  expect(await screen.findByText(warning)).toBeTruthy();
  expect(screen.getByText('Prazo · Vence em 12/02/2027')).toBeTruthy();
  failing = false;
  await press('Tentar novamente');
  expect(await screen.findByText('Prazo · Vence em 05/02/2027')).toBeTruthy();
  expect(screen.queryByText(warning)).toBeNull();
});

test('logo depois de vincular, espera as datas do processo em vez de abrir com as de antes', async () => {
  const { arrived, arrive } = later();
  let linked = false;
  await openScreen(
    '/publicacoes/pub-1',
    {
      _layout: Stack as ComponentType,
      'publicacoes/[id]/index': PublicationScreen,
      'publicacoes/[id]/atribuir': AssignScreen,
    },
    {
      'GET /publications/pub-1': () => detail(linked ? { matter: MATTER } : { matterSuggestion: MATTER }),
      'GET /publications/:id/neighbors': { previousId: null, nextId: null, position: 1, total: 1 },
      'GET /publications/:id/suggestions': async () => {
        if (!linked) return { suggestions: [DEADLINE] };
        await arrived;
        return { suggestions: [RUNNING] };
      },
      'GET /lookups/members': MEMBERS,
      'GET /workflows': [],
      'POST /publications/pub-1/link': () => {
        linked = true;
        return detail({ matter: MATTER });
      },
    },
  );
  await screen.findByText('Prazo · Vence em 12/02/2027');
  await press('Vincular a este processo');
  await waitFor(() => expect(server.sent('GET /publications/pub-1/suggestions')).toHaveLength(2));
  await press('Revisar e criar a atividade');
  expect(screen).toHavePathname(FORM);
  expect(screen.queryByText('Atividades sugeridas')).toBeNull();
  await arrive();
  await ready();
  expect(screen.queryAllByText('Prazo · Vence em 12/02/2027')).toHaveLength(0);
});

test('uma atividade escrita à mão pede título e data, diz qual falta e pode ser retirada', async () => {
  await open({ matter: MATTER });
  await ready();
  await press('Adicionar atividade');
  await save();
  expect(await screen.findByText('Revise os campos indicados')).toBeTruthy();
  expect(screen.getAllByText('Atividade 3').length).toBeGreaterThan(1);
  expect(screen.getByText('Obrigatório')).toBeTruthy();
  expect(screen.getByText('Informe a data do prazo')).toBeTruthy();
  // Corrigir um campo tira só os erros daquela atividade.
  await fireEvent.changeText(screen.getByLabelText('Título'), 'Juntar documentos');
  expect(screen.queryByText('Obrigatório')).toBeNull();
  await press('Retirar atividade');
  expect(screen.queryByText('Juntar documentos')).toBeNull();
  await save();
  await waitFor(() => expect((sent() as { createActivities: unknown[] }).createActivities).toHaveLength(2));
});

test('editar abre os campos da atividade, com o responsável do escritório', async () => {
  await open({ matter: MATTER });
  await ready();
  await press(/^Prazo para réplica, Prazo · Vence em 12\/02\/2027, responsável: Carla Mendes/);
  await fireEvent.changeText(screen.getByLabelText('Título'), 'Réplica ao banco');
  await press('Responsável, obrigatório');
  // Quem saiu do escritório não pode ser escolhido.
  expect(screen.queryByText('André Castro')).toBeNull();
  await fireEvent.press(await screen.findByText('Rafael Costa'));
  await press('Aplicar modelo de atividades');
  await fireEvent.press(await screen.findByText('Contestação (4 atividades)'));
  await save();
  await waitFor(() => expect(sent()).toBeDefined());
  expect(sent()).toMatchObject({
    createActivities: [{ title: 'Réplica ao banco', responsibleId: 'u-rafael' }, { type: 'HEARING' }],
    workflowId: 'w1',
  });
});

test('atividade do modelo que ficou com outra pessoa é avisada ao concluir', async () => {
  await open(
    { matter: MATTER },
    {
      'POST /publications/pub-1/assign': {
        ...detail({ status: 'ASSIGNED' }),
        createdActivities: [{}, {}, {}],
        reassignedActivities: 1,
      },
    },
  );
  await ready();
  await save();
  expect(await screen.findByText('3 atividades criadas e publicação concluída.')).toBeTruthy();
  expect(
    screen.getByText(
      '1 atividade do modelo ficou com outro responsável: o previsto saiu do escritório ou não vê este processo.',
    ),
  ).toBeTruthy();
});

test('a recusa do servidor aparece na atividade certa', async () => {
  await open(
    { matter: MATTER },
    {
      'POST /publications/pub-1/assign': new Refusal(422, 'VALIDATION_ERROR', 'Revise os campos indicados', {
        fieldErrors: [{ path: 'createActivities.0.startAt', message: 'Data/hora inválida' }],
      }),
    },
  );
  await ready();
  await fireEvent.press(screen.getByRole('checkbox', { name: 'Criar Prazo para réplica' }));
  await save();
  expect(await screen.findByText('Data/hora inválida')).toBeTruthy();
  // No cartão da atividade e no aviso do topo.
  expect(screen.getAllByText('Audiência de conciliação')).toHaveLength(2);
  expect(screen).toHavePathname(FORM);
});

test('outra pessoa concluiu antes: avisa e fecha, porque não há mais o que salvar', async () => {
  await open(
    { matter: MATTER },
    {
      'POST /publications/pub-1/assign': new Refusal(
        409,
        'PUBLICATION_ALREADY_ASSIGNED',
        'Esta publicação já foi atribuída a um processo.',
      ),
    },
  );
  await ready();
  await save();
  expect(await screen.findByText('Esta publicação já foi concluída.')).toBeTruthy();
  await waitFor(() => expect(screen).toHavePathname('/publicacoes/pub-1'));
});

test('aberto pela lista, espera a publicação de agora em vez de usar a cópia que a lista guardou', async () => {
  // Depois de a lista carregar, um colega vinculou a publicação a outro processo.
  const linked = { ...MATTER, id: 'p2', label: 'Loja Central x Otávio Lemos' };
  const { arrived, arrive } = later();
  await openScreen(
    '/publicacoes',
    {
      _layout: Stack as ComponentType,
      'publicacoes/index': PublicationsScreen,
      'publicacoes/[id]/atribuir': AssignScreen,
    },
    {
      'GET /publications': page([publication({ matterSuggestion: MATTER })]),
      'GET /publications/counts': counts(1),
      'GET /publication-searches': searches([]),
      'GET /publications/pub-1': async () => {
        await arrived;
        return detail({ matter: linked });
      },
      'GET /publications/:id/suggestions': { suggestions: [DEADLINE] },
      'GET /lookups/members': MEMBERS,
      'GET /workflows': [],
    },
  );
  await screen.findByText('21/12/2026');
  await act(async () => router.push(FORM as Href));
  // As sugestões já chegaram; falta a publicação.
  await act(async () => jest.advanceTimersByTimeAsync(100));
  expect(server.sent('GET /publications/pub-1/suggestions')).toHaveLength(1);
  expect(screen.queryByText('Atividades sugeridas')).toBeNull();
  await arrive();
  await ready();
  expect(screen.getByText('Loja Central x Otávio Lemos')).toBeTruthy();
});

test('sair com alterações pergunta antes', async () => {
  await open({ matter: MATTER });
  await ready();
  await fireEvent.press(screen.getByRole('checkbox', { name: 'Criar Prazo para réplica' }));
  const asked = answerAlert('Continuar editando');
  await swipeDown();
  expect(asked[0]).toContain('Descartar alterações?');
  expect(screen).toHavePathname(FORM);
});

test('do cartão do Orvya IA, as sugestões dele vêm primeiro e não se repetem', async () => {
  await open(
    { matter: MATTER },
    {
      'GET /captain/status': ASSISTANT_ON,
      'GET /captain/publications/:id/triage': { triage: analysis() },
    },
    { query: '?origem=assistente' },
  );
  await ready();
  expect(screen.getAllByRole('checkbox').map((box) => box.props.accessibilityLabel)).toEqual([
    'Criar Réplica à contestação',
    'Criar Audiência de conciliação',
  ]);
});

test('da lista, abre com o prazo sugerido no cartão', async () => {
  await open(
    { matter: MATTER },
    { 'GET /publications/:id/suggestions': { suggestions: [] } },
    { query: '?origem=lista&titulo=R%C3%A9plica%20ao%20banco&data=2027-02-12' },
  );
  await ready();
  expect(screen.getByText('Réplica ao banco')).toBeTruthy();
  expect(screen.getByText('Sugerida pelo Orvya IA.')).toBeTruthy();
});

test('a leitura do texto falhou: avisa e deixa preencher à mão', async () => {
  await open(
    { matter: MATTER },
    { 'GET /publications/:id/suggestions': new Refusal(500, 'ERRO', 'Falha interna.') },
  );
  await ready();
  expect(screen.getByText('A análise falhou; revise as atividades manualmente')).toBeTruthy();
  expect(button('Adicionar atividade')).toBeTruthy();
});

test('o texto inteiro abre sem sair do formulário', async () => {
  await open({ matter: MATTER, content: `${TEXT}\nPublique-se e intime-se.` });
  await ready();
  await press('Ver texto da publicação');
  expect(await screen.findByText('Publique-se e intime-se.')).toBeTruthy();
});

test('sem o recurso de modelos, o campo e o pedido não existem', async () => {
  await open({ matter: MATTER }, {}, { me: person({ features: { workflows: false } }) });
  await ready();
  expect(screen.queryByText('Aplicar modelo de atividades')).toBeNull();
  expect(server.sent('GET /workflows')).toHaveLength(0);
});

test.each([
  ['já concluída', { status: 'ASSIGNED' as const }, undefined, 'Esta publicação já foi concluída'],
  ['dispensada', { status: 'REJECTED' as const }, undefined, 'Esta publicação foi dispensada'],
  [
    'em escritório só para consulta',
    {},
    person({ tenant: { readOnly: true } }),
    'O escritório está em modo somente leitura. No momento, só é possível consultar.',
  ],
  [
    'para colaborador',
    {},
    person({ membership: { profile: 'COLLABORATOR' } }),
    'Você não tem acesso às publicações',
  ],
])('%s não abre o formulário', async (_case, changes, me, message) => {
  await open(changes, {}, { me });
  expect(await screen.findByText(message)).toBeTruthy();
  expect(screen.queryByText('Atividades sugeridas')).toBeNull();
});
