import { byMonth, chargeText, detailsOf, targetOf, whenOf, type TimelineItem } from './overview';

const item = (changes: Partial<TimelineItem> = {}): TimelineItem => ({
  id: 'i1',
  kind: 'NOTE',
  at: '2026-12-22T15:00:00.000Z',
  dateOnly: false,
  title: 'Primeira reunião',
  text: null,
  by: null,
  status: null,
  targetId: 'r1',
  matter: null,
  ...changes,
});

it('diz quando a atividade vence ou acontece', () => {
  const when = { dueDate: null, startAt: null, allDay: false };
  expect(whenOf(when)).toBe('Sem data');
  expect(whenOf({ ...when, dueDate: '2026-12-22' })).toBe('22/12/2026');
  // No dia inteiro vale a data pura, que não depende do fuso.
  expect(whenOf({ dueDate: '2026-12-22', startAt: '2026-12-22T03:00:00.000Z', allDay: true })).toBe(
    '22/12/2026',
  );
  expect(whenOf({ dueDate: '2026-12-22', startAt: '2026-12-22T17:30:00.000Z', allDay: false })).toMatch(
    /^22\/12\/2026.*14:30$/,
  );
});

it('monta o texto da cobrança com o link', () => {
  const charge = {
    id: 'l1',
    description: 'Honorários',
    value: '150.00',
    dueDate: '2026-12-28',
    overdue: false,
    chargeUrl: 'https://pagamento.exemplo.com.br/1',
  };
  expect(chargeText(charge, (value) => `R$ ${value}`)).toBe(
    'Olá! Segue o link para pagamento de Honorários (R$ 150.00, vencimento 28/12/2026): https://pagamento.exemplo.com.br/1',
  );
});

it('resume o item numa linha', () => {
  expect(detailsOf(item({ by: 'Carla Mendes' }))).toBe('Atendimento · por Carla Mendes');
  expect(detailsOf(item({ kind: 'WHATSAPP', count: 1 }))).toBe('WhatsApp · 1 mensagem no dia');
  expect(detailsOf(item({ kind: 'CHARGE', dueDate: '2026-12-28' }))).toBe(
    'Cobrança criada · vence em 28/12/2026',
  );
});

it('cada item abre o próprio registro ou a seção da ficha', () => {
  expect(targetOf(item({ kind: 'WHATSAPP' }))).toEqual({ href: '/conversas/r1' });
  expect(targetOf(item({ kind: 'PAYMENT' }))).toEqual({ href: '/financeiro/lancamentos/r1' });
  expect(targetOf(item({ kind: 'COMMENT' }))).toEqual({ section: 'comentarios' });
});

it('agrupa por mês, e o dia sem hora não muda de mês com o fuso', () => {
  const months = byMonth([
    item({ id: 'a', at: '2026-12-01', dateOnly: true }),
    // 1º de dezembro em UTC, ainda 30 de novembro no Brasil.
    item({ id: 'b', at: '2026-12-01T01:00:00.000Z' }),
    item({ id: 'c', at: '2026-11-10T12:00:00.000Z' }),
  ]);
  expect(months.map(({ data }) => data.map(({ id }) => id))).toEqual([['a'], ['b', 'c']]);
});
