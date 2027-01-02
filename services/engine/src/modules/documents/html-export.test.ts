import PizZip from 'pizzip';
import { expect, it } from 'vitest';
import { htmlToBlocks, htmlToDocx } from './html-export';

/** Um bloco por linha, com o marcador e sem a formatação, para comparar o documento de uma vez. */
const lines = (html: string) => htmlToBlocks(html).map((b) => `${b.tag}: ${b.prefix ?? ''}${b.runs.map((r) => (r.br ? '/' : r.text)).join('')}`);

it('caractere invisível no texto não impede o Word de abrir o documento', async () => {
  const docx = new PizZip(await htmlToDocx('<p>Linha\u0002 um</p>', 'Título\u0002'));
  expect(docx.file('word/document.xml')!.asText()).toContain('Linha um');
  for (const part of ['word/document.xml', 'docProps/core.xml']) expect(docx.file(part)!.asText()).not.toContain('\u0002');
});

it('o texto do item fica na linha do marcador, com ou sem parágrafo dentro', () => {
  expect(lines('<ol><li><p>Um</p></li><li><p>Dois <strong>fortes</strong></p></li></ol><p>Fim</p>')).toEqual(['li: 1. Um', 'li: 2. Dois fortes', 'p: Fim']);
  expect(lines('<ul>\n<li>\n<p>Um</p>\n</li>\n<li>Dois</li>\n</ul>')).toEqual(['li: • Um', 'li: • Dois']);
});

it('o resto do item mantém o recuo, sem repetir o marcador', () => {
  expect(lines('<ol><li><p>Um</p><p>Mais</p><ul><li><p>Dentro</p></li></ul><p>Fim do um</p></li><li><p>Dois</p></li></ol>')).toEqual([
    'li: 1. Um',
    'li: Mais',
    'li: • Dentro',
    'li: Fim do um',
    'li: 2. Dois',
  ]);
});

it('a lista que continua depois de outro texto mantém a numeração', () => {
  expect(lines('<ol><li><p>Um</p></li></ol><blockquote><p>Citação</p></blockquote><ol start="2"><li><p>Dois</p></li><li><p>Três</p></li></ol>')).toEqual([
    'li: 1. Um',
    'blockquote: Citação',
    'li: 2. Dois',
    'li: 3. Três',
  ]);
});

it('o item vazio guarda a sua linha, e o que começa por um título leva o marcador nele', () => {
  expect(lines('<ol><li><p></p></li><li><h2>Título</h2><p>Texto</p></li></ol>')).toEqual(['li: 1. ', 'h2: 2. Título', 'li: Texto']);
});

it('o alinhamento do parágrafo vale para o item', () => {
  expect(htmlToBlocks('<ul><li><p style="text-align:center">Um</p></li><li><p>Dois</p></li></ul>').map((b) => b.align)).toEqual(['center', undefined]);
});

it('a citação não abre uma linha em branco', () => {
  expect(lines('<p>Antes</p><blockquote><p>Um</p><p>Dois</p></blockquote><p>Depois</p>')).toEqual(['p: Antes', 'blockquote: Um', 'blockquote: Dois', 'p: Depois']);
  expect(lines('<blockquote>Solto<ul><li><p>Item</p></li></ul></blockquote>')).toEqual(['blockquote: Solto', 'li: • Item']);
});

it('no Word, o marcador e o texto saem no mesmo parágrafo', async () => {
  const docx = new PizZip(await htmlToDocx('<ol><li><p>Um</p></li><li><p>Dois</p></li></ol>', 'Lista'));
  const paragraphs = docx.file('word/document.xml')!.asText().match(/<w:p>.*?<\/w:p>/gs) ?? [];
  expect(paragraphs.map((p) => [...p.matchAll(/<w:t[^>]*>([^<]*)<\/w:t>/g)].map((m) => m[1]).join(''))).toEqual(['1. Um', '2. Dois']);
});
