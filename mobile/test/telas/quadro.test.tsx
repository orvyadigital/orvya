import { activity, event, freezeToday, LOOKUPS } from '../dados/atividades';
import { chooseFromMenus } from '../menu';
import { fireEvent, openScreen, screen, server, waitFor } from '../telas';
import { BoardScreen } from '@/features/quadro/BoardScreen';
import type { Board, Stage } from '@/features/quadro/stages';

const stage = (id: string, name: string, status: Stage['status'], isDefault = true): Stage => ({
  id,
  name,
  color: 'blue',
  status,
  isDefault,
});
const STAGES = [
  stage('s1', 'A concluir', 'OPEN'),
  stage('s2', 'Em revisão', 'OPEN', false),
  stage('s3', 'Concluída', 'DONE'),
];
const board = (changes: Partial<Board> = {}): Board => ({
  columns: STAGES.map((item, index) => ({
    stage: item,
    items: index ? [] : [activity()],
    nextCursor: null,
    total: index ? 0 : 1,
  })),
  total: 1,
  canManage: true,
  ...changes,
});
const open = (answers: Record<string, unknown> = {}) =>
  openScreen(
    '/quadro',
    { quadro: BoardScreen },
    { ...LOOKUPS, 'GET /crm/board': board(), 'GET /crm/stages': STAGES, ...answers },
    { others: ['atividades/[id]'] },
  );

beforeEach(freezeToday);
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

test('uma coluna por status, com o total, e o cartão abre a atividade', async () => {
  await open();
  for (const name of ['A concluir, 1 atividade', 'Em revisão, 0 atividades', 'Concluída, 0 atividades'])
    expect(await screen.findByLabelText(name)).toBeTruthy();
  await fireEvent.press(screen.getByLabelText(/^Prazo: Contestação/));
  expect(screen).toHavePathname('/atividades/a1');
});

test('as setas aparecem só do lado em que há mais colunas', async () => {
  await open();
  expect(await screen.findByLabelText('Ver Em revisão')).toBeTruthy();
  expect(screen.queryByLabelText('Ver A concluir')).toBeNull();
  const width = 390;
  await fireEvent(screen.getByTestId('quadro').parent!, 'layout', {
    nativeEvent: { layout: { width, height: 700 } },
  });
  const scroll = (x: number) =>
    fireEvent.scroll(screen.getByTestId('quadro'), { nativeEvent: { contentOffset: { x, y: 0 } } });
  await scroll(width);
  expect(screen.getByLabelText('Ver A concluir')).toBeTruthy();
  expect(screen.getByLabelText('Ver Concluída')).toBeTruthy();
  await scroll(width * 2);
  expect(screen.getByLabelText('Ver Em revisão')).toBeTruthy();
  expect(screen.queryByLabelText('Ver Concluída')).toBeNull();
});

test('a atividade nasce em aberto: o "+" só existe nas colunas em aberto', async () => {
  const filed = { stage: stage('s4', 'Protocolada', 'DONE', false), items: [], nextCursor: null, total: 0 };
  await open({ 'GET /crm/board': board({ columns: [...board().columns, filed] }) });
  expect(await screen.findByLabelText('Adicionar atividade em A concluir')).toBeTruthy();
  expect(screen.getByLabelText('Adicionar atividade em Em revisão')).toBeTruthy();
  for (const name of ['Concluída', 'Protocolada']) {
    expect(screen.getByLabelText(`${name}, 0 atividades`)).toBeTruthy();
    expect(screen.queryByLabelText(`Adicionar atividade em ${name}`)).toBeNull();
  }
});

test('"Mover para" leva o cartão na hora e grava a coluna', async () => {
  await open({ 'POST /crm/activities/a1/move': { ...activity(), stage: STAGES[1] } });
  const card = await screen.findByLabelText(/^Prazo: Contestação/);
  chooseFromMenus('Mover para Em revisão');
  await fireEvent(card, 'longPress');
  await waitFor(() =>
    expect(server.sent('POST /crm/activities/a1/move')[0]?.body).toEqual({ stageId: 's2' }),
  );
});

test('outro cartão vai para a coluna enquanto o primeiro ainda é salvo', async () => {
  const data = board();
  data.columns[0].items.push(activity({ id: 'a2', title: 'Ligar para o cliente' }));
  await open({ 'GET /crm/board': data, 'POST /crm/activities/:id/move': () => new Promise(() => {}) });
  const first = await screen.findByLabelText(/Contestação/);
  const second = screen.getByLabelText(/Ligar para o cliente/);
  chooseFromMenus('Mover para Em revisão', 'Mover para Em revisão');
  await fireEvent(first, 'longPress');
  await fireEvent(second, 'longPress');
  await waitFor(() => expect(server.sent('POST /crm/activities/a2/move')).toHaveLength(1));
  expect(server.sent('POST /crm/activities/a1/move')).toHaveLength(1);
});

test('o status padrão não pode ser excluído, e o do escritório diz para onde vão as atividades', async () => {
  await open({ 'DELETE /crm/stages/s2': undefined });
  const menus = chooseFromMenus();
  await fireEvent.press(await screen.findByLabelText('Opções do status A concluir'));
  await fireEvent.press(screen.getByLabelText('Opções do status Em revisão'));
  expect(menus[0].options).not.toContain('Excluir status');
  expect(menus[1].options).toContain('Excluir status');
});

test('quem não administra os status não vê as opções deles', async () => {
  await open({ 'GET /crm/board': board({ canManage: false }) });
  expect(await screen.findByLabelText('A concluir, 1 atividade')).toBeTruthy();
  expect(screen.queryByLabelText('Opções do status A concluir')).toBeNull();
});

test('o evento que termina em outro dia mostra as duas datas no cartão', async () => {
  const congress = event({ startAt: '2026-12-22T17:00:00.000Z', endAt: '2026-12-24T21:00:00.000Z' });
  const [first, ...rest] = board().columns;
  await open({ 'GET /crm/board': board({ columns: [{ ...first, items: [congress] }, ...rest] }) });
  expect(await screen.findByText('22/12/2026 14:00 – 24/12/2026 18:00')).toBeTruthy();
});

test('sem processo nem atendimento, o cartão diz o contato', async () => {
  const task = activity({
    type: 'TASK',
    title: 'Ligar',
    matter: null,
    matterId: null,
    contactId: 'c1',
    contact: { id: 'c1', name: 'Marina Prates' },
  });
  const [first, ...rest] = board().columns;
  await open({ 'GET /crm/board': board({ columns: [{ ...first, items: [task] }, ...rest] }) });
  expect(await screen.findByText('Marina Prates')).toBeTruthy();
});
