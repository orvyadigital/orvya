import { QueryClient } from '@tanstack/react-query';
import { ApiError, NetworkError } from '@/lib/errors';
import { refreshAreas } from '@/lib/refresh';
import { creationError, neutralError } from './charges';
import { isNegative, sameMoney } from './money';

describe('contas com dinheiro', () => {
  test('compara pelo valor, e não pelo texto', () => {
    expect(sameMoney('1500', '1500.00')).toBe(true);
    expect(sameMoney('12.5', '12.50')).toBe(true);
    expect(sameMoney('12.5', '12.51')).toBe(false);
    expect(sameMoney(null, '0.00')).toBe(true);
  });

  test('negativo', () => {
    expect(isNegative('-0.01')).toBe(true);
    expect(isNegative('-0.00')).toBe(false);
    expect(isNegative(null)).toBe(false);
  });
});

describe('textos das recusas', () => {
  const text = (code: string, message: string, status = 422) =>
    (neutralError(new ApiError(status, code, message)) as ApiError).message;

  test.each([
    'O detalhamento não está disponível nas cobranças do Asaas.',
    'Credencie a conta na Efí Bank.',
    'efi: invalid client_id',
    'Webhook pendente.',
    'Falha na API do provedor.',
    'Provedores fora do ar.',
  ])('nunca mostram nomes de serviços nem termos técnicos: %s', (message) => {
    expect(text('CHARGE_UNSUPPORTED', message)).toBe(
      'O serviço de cobrança recusou a operação. Confira os dados do cliente e da conta.',
    );
    // Repetir só ajuda quando o serviço não respondeu.
    expect(text('UNKNOWN', message, 503)).toBe(
      'O serviço de cobrança não respondeu agora. Tente novamente em instantes.',
    );
  });

  test.each([
    [
      'ENTRY_HAS_PAID_CHARGE',
      'Este lançamento foi baixado pelo pagamento da cobrança no provedor. Para desfazer a baixa, estorne a cobrança no provedor: o lançamento volta a ficar em aberto.',
      'Este lançamento foi baixado pelo pagamento da cobrança no serviço de cobrança. Para desfazer a baixa, estorne a cobrança no serviço de cobrança: o lançamento volta a ficar em aberto.',
    ],
    [
      'BILL_PAID_BY_CHARGE',
      'Este pagamento foi confirmado pelo provedor de cobrança e não pode ser desfeito aqui.',
      'Este pagamento foi confirmado pelo serviço de cobrança e não pode ser desfeito aqui.',
    ],
    [
      'CHARGE_TARGET_CHANGED',
      'O registro mudou enquanto a cobrança era emitida, e não foi possível cancelá-la no provedor. Cancele-a em Cobranças antes de emitir outra.',
      'O registro mudou enquanto a cobrança era emitida, e não foi possível cancelá-la no serviço de cobrança. Cancele-a em Cobranças antes de emitir outra.',
    ],
    [
      'CHARGE_INTEREST_LIMIT',
      'Os juros padrão desta conta passam de 9,9% ao mês, o máximo nas cobranças da Efí. Ajuste os padrões de cobrança da conta e emita de novo.',
      'Os juros padrão desta conta passam de 9,9% ao mês, o máximo nas cobranças dela. Ajuste os padrões de cobrança da conta pelo computador e emita de novo.',
    ],
    [
      'ASAAS_invalid_cpfCnpj',
      'CPF/CNPJ recusado pelo provedor de cobrança.',
      'CPF/CNPJ recusado pelo serviço de cobrança.',
    ],
  ])('a recusa definitiva diz o motivo e a saída: %s', (code, message, shown) =>
    expect(text(code, message)).toBe(shown),
  );

  test('o que explica o que corrigir continua como veio', () => {
    for (const message of [
      'A data de vencimento deve ser hoje ou futura.',
      'Informe o telefone do cliente para definir o pagador.',
      'O benefício não se aplica.',
    ])
      expect(text('DUE_DATE_PAST', message)).toBe(message);
  });

  test('guarda a situação, os campos e o código para o suporte', () => {
    const original = new ApiError(409, 'BILL_HAS_CHARGE', 'Texto do servidor', { fieldErrors: [] }, 'req_1');
    expect(neutralError(original)).toMatchObject({
      status: 409,
      code: 'BILL_HAS_CHARGE',
      message: 'Esta fatura tem uma cobrança em aberto. Cancele a cobrança antes.',
      details: { fieldErrors: [] },
      requestId: 'req_1',
    });
    const offline = new NetworkError();
    expect(neutralError(offline)).toBe(offline);
  });

  test('sem resposta ao criar, pede para conferir antes de repetir', () => {
    expect(creationError(new NetworkError(true))).toMatchObject({
      message: 'Não foi possível confirmar se foi salvo. Confira a lista antes de tentar de novo.',
    });
  });
});

test('gravar um lançamento renova também o histórico dele', async () => {
  const client = new QueryClient();
  const shown = [
    ['history', 'ENTRY', 'l-1'],
    ['workspace', 'summary'],
    ['billing', 'summary', null],
  ];
  for (const key of shown) client.setQueryData(key, {});
  await refreshAreas(client, 'financial');
  for (const key of shown) expect(client.getQueryState(key)?.isInvalidated).toBe(true);
  client.clear();
});
