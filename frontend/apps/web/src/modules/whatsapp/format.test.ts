import { expect, it } from 'vitest';
import {
  canForward,
  closingSoon,
  contactInitials,
  fileProblem,
  formatText,
  missingVariables,
  startsTurn,
  variableLabel,
  windowOpen,
} from './format';

it('formata como o WhatsApp, sem mexer no que não é formatação', () => {
  expect(formatText('Traga *RG* e _CPF_')).toEqual([
    { text: 'Traga ' },
    { text: 'RG', style: 'bold' },
    { text: ' e ' },
    { text: 'CPF', style: 'italic' },
  ]);
  for (const plain of ['2*3*4', 'arquivo_final_v2', '* item', 'sem nada'])
    expect(formatText(plain)).toEqual([{ text: plain }]);
});

it('o endereço não leva a pontuação da frase', () => {
  expect(formatText('Veja https://exemplo.com.br/a.')).toEqual([
    { text: 'Veja ' },
    { text: 'https://exemplo.com.br/a', href: 'https://exemplo.com.br/a' },
    { text: '.' },
  ]);
  expect(formatText('javascript:alert(1)')).toEqual([{ text: 'javascript:alert(1)' }]);
});

it('acha as variáveis sem dado, uma vez cada', () => {
  expect(missingVariables('Olá {{cliente.nome}}, {{ processo.numero }} e {{cliente.nome}}')).toEqual([
    '{{cliente.nome}}',
    '{{ processo.numero }}',
  ]);
  expect(missingVariables('Olá, Ana')).toEqual([]);
  expect(variableLabel('{{ processo.numero }}')).toBe('número do processo');
});

it('janela de 24 horas: aberta, perto do fim e fechada', () => {
  const now = Date.parse('2026-12-28T12:00:00Z');
  expect(windowOpen('2026-12-28T12:00:01Z', now)).toBe(true);
  expect(windowOpen('2026-12-28T12:00:00Z', now)).toBe(false);
  expect(windowOpen(null, now)).toBe(false);
  expect(closingSoon('2026-12-28T12:01:30Z', now)).toBe('1 minuto');
  expect(closingSoon('2026-12-28T18:00:00Z', now)).toBeNull();
});

it('recusa arquivo vazio ou acima do limite do tipo', () => {
  const file = (type: string, mb: number) => {
    const f = new File(['x'], 'arquivo', { type });
    Object.defineProperty(f, 'size', { value: mb * 1_048_576 });
    return f;
  };
  expect(fileProblem(file('image/png', 0))).toContain('vazio');
  expect(fileProblem(file('image/png', 6))).toContain('5 MB');
  expect(fileProblem(file('video/mp4', 17))).toContain('16 MB');
  expect(fileProblem(file('application/pdf', 20))).toBeNull();
});

it('iniciais do contato: uma ou duas letras, sem emoji nem número', () => {
  expect(contactInitials('Maria da Silva')).toBe('MS');
  expect(contactInitials('ana')).toBe('A');
  expect(contactInitials('🌻 Érica Lima ⚖️')).toBe('ÉL');
  expect(contactInitials('+55 11 98765-4321')).toBeNull();
  expect(contactInitials(null)).toBeNull();
});

it('uma sequência nova começa quando muda o lado, a pessoa ou o dia', () => {
  const ana = { direction: 'OUT', origin: 'OFFICE', sentBy: 'Ana', sentAt: '2026-12-28T15:00:00Z' };
  expect(startsTurn(ana, undefined)).toBe(true);
  expect(startsTurn(ana, { ...ana, sentAt: '2026-12-28T14:59:00Z' })).toBe(false);
  expect(startsTurn(ana, { ...ana, sentBy: 'Bruno' })).toBe(true);
  expect(startsTurn(ana, { ...ana, origin: 'AI', sentBy: null })).toBe(true);
  expect(startsTurn(ana, { ...ana, direction: 'IN', origin: 'CUSTOMER', sentBy: null })).toBe(true);
  expect(startsTurn(ana, { ...ana, sentAt: '2026-12-26T15:00:00Z' })).toBe(true);
});

it('só encaminha o que a Meta aceita de volta', () => {
  const text = { type: 'text', body: 'Oi', media: null, revoked: false };
  expect(canForward(text)).toBe(true);
  expect(canForward({ ...text, revoked: true })).toBe(false);
  expect(canForward({ ...text, type: 'unsupported', body: null })).toBe(false);
  expect(canForward({ ...text, type: 'image', body: null, media: { status: 'READY' } })).toBe(true);
  expect(canForward({ ...text, type: 'image', body: null, media: { status: 'EXPIRED' } })).toBe(false);
});
