import { expect, it } from 'vitest';
import { closingSoon, fileProblem, formatText, missingVariables, variableLabel, windowOpen } from './format';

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
