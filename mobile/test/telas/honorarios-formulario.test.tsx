import { Stack } from 'expo-router';
import { slowPick } from '../arquivos';
import { expense, honorary, MEMBERS, RECEIVED, SUCCESS } from '../dados/cobrancas';
import { freezeToday, pick } from '../dados/financeiro';
import { chooseFromMenus } from '../menu';
import { fireEvent, openScreen, person, Refusal, screen, server, swipeDown, waitFor } from '../telas';
import { EditFeeScreen, NewFeeScreen } from '@/features/honorarios/FeeFormScreen';
import * as files from '@/lib/files';

const SUGGESTIONS = ({ query }: { query: URLSearchParams }) =>
  query.get('type') === 'contact'
    ? [{ id: 'p-marina', label: 'Marina Duarte', sublabel: 'Cliente', kind: 'PERSON' }]
    : [
        { id: 'm-1', label: 'Marina Duarte x Banco Lagoa Clara', sublabel: 'Ficha 0001', kind: 'MATTER' },
        { id: 'at-1', label: 'Primeira conversa', sublabel: null, kind: 'CONSULTATION' },
      ];

const open = (path: string, answers: Record<string, unknown> = {}, options = {}) =>
  openScreen(
    path,
    { _layout: Stack, 'honorarios/novo': NewFeeScreen, 'honorarios/[id]/editar': EditFeeScreen },
    { 'GET /lookups/members': MEMBERS, 'GET /suggest': SUGGESTIONS, ...answers },
    { others: ['agenda'], ...options },
  );

const save = async () => fireEvent.press(screen.getByLabelText('Salvar'));
const choose = async (field: string, option: string) => {
  await fireEvent.press(screen.getByLabelText(field));
  await pick(option);
};
/** Já ligado ao processo e ao cliente, como ao partir de um deles. */
const FROM_MATTER =
  'processo=m-1&processoNome=Marina%20Duarte%20x%20Banco&contato=p-marina&contatoNome=Marina%20Duarte';
const LINKS = {
  matterId: 'm-1',
  consultationId: null,
  clientId: 'p-marina',
  responsibleId: 'u-carla',
};

beforeEach(freezeToday);
afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});

describe('novo honorário', () => {
  test('confere os campos antes de enviar e envia com os vínculos escolhidos', async () => {
    await open('/honorarios/novo?tipo=honorario', { 'POST /honoraries': [honorary()] });
    await fireEvent.press(await screen.findByLabelText('Salvar'));
    expect(await screen.findByText('Revise os campos indicados')).toBeTruthy();
    expect(screen.getByText('Processo ou atendimento, Cliente, Valor, Descrição')).toBeTruthy();
    expect(server.sent('POST /honoraries')).toEqual([]);

    await choose('Processo ou atendimento, obrigatório', 'Primeira conversa');
    await choose('Cliente, obrigatório', 'Marina Duarte, Cliente');
    await choose('Responsável, obrigatório', 'Rafael Costa');
    await fireEvent.changeText(screen.getByLabelText('Valor'), '1500,00');
    await fireEvent.changeText(screen.getByLabelText('Descrição'), ' Honorários iniciais ');
    // Cada correção tira só o próprio erro.
    expect(screen.queryByText('Obrigatório')).toBeNull();
    await save();
    expect(await screen.findByText('O honorário foi salvo.')).toBeTruthy();
    expect(server.sent('POST /honoraries')[0].body).toEqual({
      kind: 'FIXED',
      items: [
        {
          dueDate: '2026-12-22',
          value: '1500.00',
          description: 'Honorários iniciais',
          recurringMonthly: false,
        },
      ],
      matterId: null,
      consultationId: 'at-1',
      clientId: 'p-marina',
      responsibleId: 'u-rafael',
    });
    expect(screen).toHavePathname('/agenda');
    expect(server.missing).toEqual([]);
  });

  test('parcelas: a seguinte sai pronta, pode ser alterada e removida', async () => {
    await open(`/honorarios/novo?tipo=honorario&${FROM_MATTER}`, { 'POST /honoraries': [] });
    await fireEvent.changeText(await screen.findByLabelText('Valor'), '500,00');
    await fireEvent.changeText(screen.getByLabelText('Descrição'), 'Parcela');
    await fireEvent.press(screen.getByLabelText('Adicionar outra parcela'));
    await fireEvent.press(screen.getByLabelText('Adicionar outra parcela'));
    expect(screen.getByText('Parcela 3')).toBeTruthy();
    await fireEvent.changeText(screen.getAllByLabelText('Valor')[2], '750,00');
    await fireEvent.press(screen.getByLabelText('Remover Parcela 2'));
    await save();
    await waitFor(() => expect(server.sent('POST /honoraries')).toHaveLength(1));
    const line = { description: 'Parcela', recurringMonthly: false };
    expect(server.sent('POST /honoraries')[0].body).toMatchObject({
      items: [
        { ...line, dueDate: '2026-12-22', value: '500.00' },
        { ...line, dueDate: '2027-02-22', value: '750.00' },
      ],
      ...LINKS,
    });
  });

  test('remover uma parcela não deixa o erro dela na que tomou o lugar', async () => {
    await open(`/honorarios/novo?tipo=honorario&${FROM_MATTER}`);
    await fireEvent.changeText(await screen.findByLabelText('Valor'), '500,00');
    await fireEvent.changeText(screen.getByLabelText('Descrição'), 'Parcela');
    await fireEvent.press(screen.getByLabelText('Adicionar outra parcela'));
    await fireEvent.press(screen.getByLabelText('Adicionar outra parcela'));
    await fireEvent.changeText(screen.getAllByLabelText('Valor')[1], '');
    await save();
    expect(await screen.findByText('Obrigatório')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Remover Parcela 2'));
    expect(screen.queryByText('Obrigatório')).toBeNull();
    expect(screen.queryByText('Revise os campos indicados')).toBeNull();
    expect(screen.getAllByLabelText('Valor').map(({ props }) => props.value)).toEqual(['500,00', '500,00']);
  });

  test('repetir mensalmente vai marcado na linha', async () => {
    await open(`/honorarios/novo?tipo=honorario&${FROM_MATTER}`, { 'POST /honoraries': [] });
    await fireEvent.changeText(await screen.findByLabelText('Valor'), '500,00');
    await fireEvent.changeText(screen.getByLabelText('Descrição'), 'Assessoria');
    await fireEvent.press(screen.getByLabelText('Repetir mensalmente'));
    await save();
    await waitFor(() => expect(server.sent('POST /honoraries')).toHaveLength(1));
    expect(server.sent('POST /honoraries')[0].body).toMatchObject({ items: [{ recurringMonthly: true }] });
  });

  test('percentual no êxito', async () => {
    await open(`/honorarios/novo?tipo=honorario&${FROM_MATTER}`, { 'POST /honoraries': [SUCCESS] });
    await fireEvent.press(await screen.findByRole('tab', { name: '% no êxito' }));
    expect(screen.queryByLabelText('Valor')).toBeNull();
    expect(screen.queryByLabelText('Valor do honorário')).toBeNull();
    await save();
    expect(await screen.findByText('% de honorário, Descrição')).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('% de honorário'), '12,5%');
    await fireEvent.changeText(screen.getByLabelText('Descrição'), 'Sobre o acordo');
    await fireEvent.press(screen.getByLabelText('Alertar ao encerrar o processo'));
    await save();
    await waitFor(() => expect(server.sent('POST /honoraries')).toHaveLength(1));
    expect(server.sent('POST /honoraries')[0].body).toEqual({
      kind: 'SUCCESS_PERCENTAGE',
      successPct: 12.5,
      alertOnClose: true,
      description: 'Sobre o acordo',
      ...LINKS,
    });
  });

  test('o endereço já pode pedir o percentual no êxito', async () => {
    await open('/honorarios/novo?tipo=exito');
    expect(await screen.findByLabelText('% de honorário')).toBeTruthy();
  });

  test('a recusa de um campo aparece nele e sai quando ele muda', async () => {
    await open(`/honorarios/novo?tipo=honorario&${FROM_MATTER}`, {
      'POST /honoraries': new Refusal(422, 'VALIDATION_ERROR', 'Revise os campos indicados', {
        fieldErrors: [{ path: 'matterId', message: 'Processo ou caso não encontrado' }],
      }),
    });
    await fireEvent.changeText(await screen.findByLabelText('Valor'), '500,00');
    await fireEvent.changeText(screen.getByLabelText('Descrição'), 'Assessoria');
    await save();
    expect(await screen.findByText('Processo ou caso não encontrado')).toBeTruthy();
    await choose('Processo ou atendimento, obrigatório', 'Marina Duarte x Banco Lagoa Clara, Ficha 0001');
    expect(screen.queryByText('Processo ou caso não encontrado')).toBeNull();
  });

  test('sem resposta do servidor, manda conferir antes de repetir e mantém o que foi escrito', async () => {
    await open(`/honorarios/novo?tipo=honorario&${FROM_MATTER}`);
    await fireEvent.changeText(await screen.findByLabelText('Valor'), '500,00');
    await fireEvent.changeText(screen.getByLabelText('Descrição'), 'Assessoria');
    server.offline = true;
    await save();
    expect(
      await screen.findByText(
        'Não foi possível confirmar se foi salvo. Confira a lista antes de tentar de novo.',
      ),
    ).toBeTruthy();
    expect(screen.getByLabelText('Descrição').props.value).toBe('Assessoria');
  });
});

describe('editar', () => {
  test('envia só o que mudou', async () => {
    await open('/honorarios/h-1/editar?tipo=honorario', {
      'GET /honoraries/h-1': honorary(),
      'PUT /honoraries/h-1': honorary(),
    });
    const value = await screen.findByLabelText('Valor');
    expect(value.props.value).toBe('1.500,00');
    // Na edição não há outra parcela nem repetição.
    expect(screen.queryByLabelText('Adicionar outra parcela')).toBeNull();
    expect(screen.queryByLabelText('Repetir mensalmente')).toBeNull();
    await fireEvent.changeText(value, '1750,00');
    await save();
    await waitFor(() => expect(server.sent('PUT /honoraries/h-1')).toHaveLength(1));
    expect(server.sent('PUT /honoraries/h-1')[0].body).toEqual({ value: '1750.00' });
  });

  test('o honorário antigo sem processo nem atendimento continua editável', async () => {
    const old = honorary({ matterId: null, matter: null });
    await open('/honorarios/h-1/editar?tipo=honorario', {
      'GET /honoraries/h-1': old,
      'PUT /honoraries/h-1': old,
    });
    await fireEvent.changeText(await screen.findByLabelText('Descrição'), 'Honorários finais');
    await save();
    await waitFor(() => expect(server.sent('PUT /honoraries/h-1')).toHaveLength(1));
    expect(server.sent('PUT /honoraries/h-1')[0].body).toEqual({ description: 'Honorários finais' });
  });

  test('o honorário por êxito mantém o próprio formulário', async () => {
    await open('/honorarios/h-2/editar?tipo=honorario', {
      'GET /honoraries/h-2': SUCCESS,
      'PUT /honoraries/h-2': SUCCESS,
    });
    expect((await screen.findByLabelText('% de honorário')).props.value).toBe('12,5');
    await fireEvent.press(screen.getByLabelText('Alertar ao encerrar o processo'));
    await save();
    await waitFor(() => expect(server.sent('PUT /honoraries/h-2')[0]?.body).toEqual({ alertOnClose: false }));
  });

  test('confirmado o êxito, o honorário recebe o valor e o vencimento', async () => {
    await open('/honorarios/h-2/editar?tipo=honorario', {
      'GET /honoraries/h-2': SUCCESS,
      'PUT /honoraries/h-2': SUCCESS,
    });
    await fireEvent.changeText(await screen.findByLabelText('Valor do honorário'), '5000,00');
    await save();
    expect(await screen.findByText('Obrigatório')).toBeTruthy();
    expect(server.sent('PUT /honoraries/h-2')).toEqual([]);
    await fireEvent.press(screen.getByLabelText('Vencimento, obrigatório'));
    await fireEvent.press(await screen.findByTestId('day-2026-12-23'));
    await save();
    await waitFor(() => expect(server.sent('PUT /honoraries/h-2')).toHaveLength(1));
    expect(server.sent('PUT /honoraries/h-2')[0].body).toEqual({ value: '5000.00', dueDate: '2026-12-23' });
  });

  test('o que foi faturado enquanto isso explica e não abre o formulário', async () => {
    await open('/honorarios/h-3/editar?tipo=honorario', { 'GET /honoraries/h-3': RECEIVED });
    expect(await screen.findByText('Já faturado')).toBeTruthy();
    expect(screen.queryByLabelText('Salvar')).toBeNull();
  });

  test('sem conexão, a edição pode ser enviada de novo e não manda conferir a lista', async () => {
    await open('/honorarios/h-1/editar?tipo=honorario', { 'GET /honoraries/h-1': honorary() });
    await fireEvent.changeText(await screen.findByLabelText('Descrição'), 'Honorários finais');
    server.offline = true;
    await save();
    expect(await screen.findByText(/^Sem conexão/)).toBeTruthy();
    expect(screen.queryByText(/Confira a lista/)).toBeNull();
    expect(screen.getByLabelText('Descrição').props.value).toBe('Honorários finais');
  });

  test('uma despesa vira adiantamento', async () => {
    await open('/honorarios/d-1/editar?tipo=despesa', {
      'GET /expenses/d-1': expense(),
      'PUT /expenses/d-1': expense({ kind: 'ADVANCE' }),
    });
    await fireEvent.press(await screen.findByRole('tab', { name: 'Adiantamento' }));
    await save();
    expect(await screen.findByText('O adiantamento foi salvo.')).toBeTruthy();
    expect(server.sent('PUT /expenses/d-1')[0].body).toEqual({ kind: 'ADVANCE' });
    // Os anexos entram pela tela da despesa.
    expect(screen.queryByLabelText('Fotografar comprovante')).toBeNull();
  });
});

test.each([
  ['Escritório em modo somente leitura', person({ tenant: { readOnly: true } })],
  ['Acesso restrito', person({ features: { billing: false } })],
])('quem não pode lançar vê a explicação, e a folha fecha: %s', async (reason, me) => {
  await open('/honorarios/h-1/editar?tipo=honorario', { 'GET /honoraries/h-1': honorary() }, { me });
  expect(await screen.findByText(reason)).toBeTruthy();
  expect(server.sent('GET /honoraries/h-1')).toEqual([]);
  expect(screen.queryByLabelText('Salvar')).toBeNull();
  await swipeDown();
  expect(screen).toHavePathname('/agenda');
});

describe('nova despesa', () => {
  const photo = { uri: 'file:///foto.jpg', name: 'Foto.jpg', mime: 'image/jpeg', size: 2000 };
  const slip = { uri: 'file:///guia.pdf', name: 'guia.pdf', mime: 'application/pdf', size: 1000 };
  /** O que foi enviado com arquivos: os nomes dos campos e os valores das linhas. */
  const sentForm = async () => {
    await waitFor(() => expect(server.sent('POST /expenses')).toHaveLength(1));
    const form = server.sent('POST /expenses')[0].body as unknown as {
      get(name: string): string;
      keys(): Iterable<string>;
    };
    return { fields: [...form.keys()], data: JSON.parse(form.get('data')) };
  };

  test('sem comprovante vai como texto, sem precisar de processo', async () => {
    await open('/honorarios/novo?tipo=despesa&contato=p-marina&contatoNome=Marina%20Duarte', {
      'POST /expenses': [expense()],
    });
    await fireEvent.changeText(await screen.findByLabelText('Valor'), '80,50');
    await fireEvent.changeText(screen.getByLabelText('Descrição'), 'Custas iniciais');
    await save();
    expect(await screen.findByText('A despesa foi salva.')).toBeTruthy();
    expect(server.sent('POST /expenses')[0].body).toEqual({
      kind: 'CLIENT_EXPENSE',
      items: [{ date: '2026-12-22', value: '80.50', description: 'Custas iniciais' }],
      ...LINKS,
      matterId: null,
    });
  });

  test('a foto e o arquivo seguem na linha a que pertencem', async () => {
    await open('/honorarios/novo?tipo=despesa&contato=p-marina&contatoNome=Marina%20Duarte', {
      'POST /expenses': [expense()],
    });
    jest.spyOn(files, 'takePhoto').mockResolvedValue([photo]);
    jest.spyOn(files, 'pickDocuments').mockResolvedValue([slip]);
    chooseFromMenus('Arquivos');
    await fireEvent.press(await screen.findByLabelText('Fotografar comprovante'));
    expect(await screen.findByText('Foto.jpg')).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('Valor'), '10,00');
    await fireEvent.changeText(screen.getByLabelText('Descrição'), 'Táxi');
    await fireEvent.press(screen.getByLabelText('Adicionar outra despesa'));
    await fireEvent.changeText(screen.getAllByLabelText('Valor')[1], '20,00');
    await fireEvent.changeText(screen.getAllByLabelText('Descrição')[1], 'Guia');
    await fireEvent.press(screen.getAllByLabelText('Carregar documento (comprovante)')[1]);
    expect(await screen.findByText('guia.pdf')).toBeTruthy();
    await save();
    const { fields, data } = await sentForm();
    expect(fields).toEqual(['data', 'files.0"; filename="Foto.jpg', 'files.1"; filename="guia.pdf']);
    expect(data).toMatchObject({
      items: [
        { value: '10.00', description: 'Táxi' },
        { value: '20.00', description: 'Guia' },
      ],
    });
  });

  test('o que se preenche enquanto o comprovante chega continua no formulário', async () => {
    await open('/honorarios/novo?tipo=despesa&contato=p-marina&contatoNome=Marina%20Duarte', {
      'POST /expenses': [expense()],
    });
    const chosen = slowPick();
    jest.spyOn(files, 'pickDocuments').mockReturnValue(chosen.files);
    chooseFromMenus('Arquivos');
    await fireEvent.press(await screen.findByLabelText('Carregar documento (comprovante)'));
    await fireEvent.changeText(screen.getByLabelText('Valor'), '20,00');
    await fireEvent.changeText(screen.getByLabelText('Descrição'), 'Guia');
    await fireEvent.press(screen.getByLabelText('Adicionar outra despesa'));
    await fireEvent.changeText(screen.getAllByLabelText('Valor')[1], '80,50');
    // O arquivo é da linha em que foi pedido, pela posição: nenhuma sai antes de ele chegar.
    expect(screen.getByLabelText('Remover Despesa 1')).toBeDisabled();
    await chosen.arrive(slip);
    expect(await screen.findByText('guia.pdf')).toBeTruthy();
    expect(screen.getByLabelText('Remover Despesa 1')).toBeEnabled();

    const shot = slowPick();
    jest.spyOn(files, 'takePhoto').mockReturnValue(shot.files);
    await fireEvent.press(screen.getByLabelText('Fotografar comprovante'));
    await fireEvent.changeText(screen.getAllByLabelText('Descrição')[1], 'Táxi');
    await shot.arrive(photo);
    expect(await screen.findByText('Foto.jpg')).toBeTruthy();
    await save();
    const { fields, data } = await sentForm();
    expect(fields).toEqual(['data', 'files.0"; filename="guia.pdf', 'files.1"; filename="Foto.jpg']);
    expect(data).toMatchObject({
      items: [
        { value: '20.00', description: 'Guia' },
        { value: '80.50', description: 'Táxi' },
      ],
    });
  });

  test('"Salvar" espera a foto e o arquivo que ainda estão chegando', async () => {
    await open('/honorarios/novo?tipo=despesa');
    const shot = slowPick();
    jest.spyOn(files, 'takePhoto').mockReturnValue(shot.files);
    await fireEvent.press(await screen.findByLabelText('Fotografar comprovante'));
    expect(screen.getByLabelText('Salvar')).toBeDisabled();
    expect(screen.getByLabelText('Carregar documento (comprovante)')).toBeDisabled();
    await shot.arrive(photo);
    expect(await screen.findByText('Foto.jpg')).toBeTruthy();
    expect(screen.getByLabelText('Salvar')).toBeEnabled();

    const chosen = slowPick();
    jest.spyOn(files, 'pickDocuments').mockReturnValue(chosen.files);
    chooseFromMenus('Arquivos');
    await fireEvent.press(screen.getByLabelText('Carregar documento (comprovante)'));
    expect(screen.getByLabelText('Salvar')).toBeDisabled();
    expect(screen.getByLabelText('Fotografar comprovante')).toBeDisabled();
    await chosen.arrive(slip);
    expect(await screen.findByText('guia.pdf')).toBeTruthy();
    expect(screen.getByLabelText('Salvar')).toBeEnabled();
  });

  test('a câmera que falha avisa', async () => {
    await open('/honorarios/novo?tipo=despesa');
    jest.spyOn(files, 'takePhoto').mockRejectedValue(new Error('câmera'));
    await fireEvent.press(await screen.findByLabelText('Fotografar comprovante'));
    expect(await screen.findByText('Não foi possível usar a câmera. Tente de novo.')).toBeTruthy();
    expect(screen.getByLabelText('Salvar')).toBeEnabled();
  });
});
