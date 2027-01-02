import { expect, it } from 'vitest';
import {
  activeStyles,
  breakLine,
  formatBlocks,
  formatText,
  fromHtml,
  toggleBlock,
  toggleStyle,
  type TextEdit,
} from './richText';

const apply = (text: string, edit: TextEdit | null) =>
  edit ? text.slice(0, edit.from) + edit.insert + text.slice(edit.to) : text;

it('formata como o WhatsApp, sem mexer no que não é formatação', () => {
  expect(formatText('Traga *RG* e _CPF_')).toEqual([
    { text: 'Traga ' },
    { text: 'RG', styles: ['bold'] },
    { text: ' e ' },
    { text: 'CPF', styles: ['italic'] },
  ]);
  expect(formatText('*_urgente_*')).toEqual([{ text: 'urgente', styles: ['bold', 'italic'] }]);
  expect(formatText('```a\nb```')).toEqual([{ text: 'a\nb', styles: ['code'] }]);
  for (const plain of ['2*3*4', 'arquivo_final_v2', '* item', '**', 'sem nada'])
    expect(formatText(plain)).toEqual([{ text: plain }]);
});

it('o endereço não leva a pontuação da frase', () => {
  expect(formatText('Veja https://exemplo.com.br/a.')).toEqual([
    { text: 'Veja ' },
    { text: 'https://exemplo.com.br/a', href: 'https://exemplo.com.br/a' },
    { text: '.' },
  ]);
  expect(formatText('javascript:alert(1)')).toEqual([{ text: 'javascript:alert(1)' }]);
  // Nem uma mensagem inteira de sinais demora.
  const long = `http://a${'.'.repeat(60_000)}b`;
  const start = performance.now();
  expect(formatText(`${long}.`)).toEqual([{ text: long, href: long }, { text: '.' }]);
  expect(performance.now() - start).toBeLessThan(1000);
});

it('separa a citação e põe o ponto nos itens', () => {
  expect(formatBlocks('Oi\n> citado\n- item')).toEqual([
    { quote: false, parts: [{ text: 'Oi' }] },
    { quote: true, parts: [{ text: 'citado' }] },
    { quote: false, parts: [{ text: '• item' }] },
  ]);
});

it('põe e tira a formatação da seleção, linha por linha e com a palavra inteira', () => {
  expect(toggleStyle('Traga o RG hoje', 8, 10, 'bold')).toEqual({
    from: 8,
    to: 10,
    insert: '*RG*',
    select: [9, 11],
  });
  expect(toggleStyle('Traga o *RG* hoje', 9, 11, 'bold')).toEqual({
    from: 8,
    to: 12,
    insert: 'RG',
    select: [8, 10],
  });
  const bold = (text: string, start = 0, end = text.length) =>
    apply(text, toggleStyle(text, start, end, 'bold'));
  expect(bold('um\ndois')).toBe('*um*\n*dois*');
  expect(bold('*um*\n*dois*')).toBe('um\ndois');
  // O que já estava em negrito entra no trecho novo.
  expect(bold('*a* b')).toBe('*a b*');
  expect(bold('_a_')).toBe('*_a_*');
  // Sem seleção, a palavra do cursor; sem palavra, os sinais em volta dele.
  expect(bold('oi RG', 4, 4)).toBe('oi *RG*');
  expect(toggleStyle('', 0, 0, 'bold')).toMatchObject({ insert: '**', select: [1, 1] });
  expect(toggleStyle('a  b', 1, 3, 'bold')).toBeNull();
  expect(activeStyles('*_a_* b', 2, 3)).toEqual(['bold', 'italic']);
  expect(activeStyles('*_a_* b', 0, 7)).toEqual([]);
});

it('listas e citação valem para as linhas da seleção e continuam na quebra', () => {
  const text = 'RG\nCPF';
  const numbered = apply(text, toggleBlock(text, 1, 4, 'number'));
  expect(numbered).toBe('1. RG\n2. CPF');
  expect(apply(numbered, toggleBlock(numbered, 0, numbered.length, 'bullet'))).toBe('- RG\n- CPF');
  expect(apply(numbered, toggleBlock(numbered, 0, numbered.length, 'number'))).toBe(text);
  expect(breakLine('1. RG', 5, 5)).toEqual({ from: 5, to: 5, insert: '\n2. ' });
  // Item vazio: a lista termina.
  expect(breakLine('1. RG\n2. ', 9, 9)).toEqual({ from: 6, to: 9, insert: '' });
  expect(breakLine('Oi', 2, 2)).toEqual({ from: 2, to: 2, insert: '\n' });
});

it('converte o texto formatado que foi colado', () => {
  expect(fromHtml('<p><b>RG</b> e <span style="font-style:italic">CPF</span></p>')).toBe('*RG* e _CPF_');
  expect(fromHtml('<ul><li>RG</li><li><b>CPF</b></li></ul>')).toBe('- RG\n- *CPF*');
  expect(fromHtml('<ol><li>RG</li><li>CPF</li></ol>')).toBe('1. RG\n2. CPF');
  expect(fromHtml('<ol start="3"><li>RG</li><li>CPF</li></ol>')).toBe('3. RG\n4. CPF');
  // Sem formatação, no meio de uma palavra ou em tabela, vale o texto simples.
  const table = document.createElement('table');
  table.insertRow().insertCell().innerHTML = '<b>a</b>';
  for (const html of [
    '',
    '<p>Texto</p>',
    '<b style="font-weight:normal"><p>Texto</p></b>',
    '<p>pa<b>la</b>vra</p>',
    table.outerHTML,
  ])
    expect(fromHtml(html)).toBeNull();
});
