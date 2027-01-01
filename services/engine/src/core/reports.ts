import PDFDocument from 'pdfkit';
import { brandLogo, LOGO_RATIO } from './brand';
import { brandFonts, fontPath } from './fonts';
import { tokenValues } from './tokens';

// Geração de relatórios PDF e planilhas XLSX reutilizada por todos os módulos (doc 01 §2 itens 28/29).

export type PdfBlock =
  | { kind: 'heading'; text: string }
  | { kind: 'text'; text: string; muted?: boolean }
  | { kind: 'fields'; items: [string, string | null | undefined][] }
  | { kind: 'record'; items: [string, string | null | undefined][] }
  | { kind: 'table'; columns: { header: string; width: number; align?: 'left' | 'right' }[]; rows: string[][] }
  | { kind: 'spacer' }
  | { kind: 'pageBreak' };

/** Mais do que cabe numa página inteira: para saber se a linha passa dela, basta medir até aqui. */
const PAGE_CHARS = 20_000;

/** Altura do logo no cabeçalho e espaço até o título, como no cabeçalho anterior (texto de 16 pt). */
const LOGO_HEIGHT = 18;
const HEADER_GAP = 15;

const C = {
  primary: tokenValues['color-primary'],
  text: tokenValues['color-text'],
  muted: tokenValues['color-text-muted'],
  border: tokenValues['color-gray-300'],
  bg: tokenValues['color-gray-100'],
};

/** Documento PDF A4 com cabeçalho do escritório, título e blocos. */
export function buildPdf(opts: { title: string; subtitle?: string; office?: string; blocks: PdfBlock[] }): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 48, bufferPages: true, font: fontPath('regular'), info: { Title: opts.title, Producer: 'Orvya' } });
    const F = brandFonts(doc);
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    const width = doc.page.width - 96;

    // Cabeçalho com o logo horizontal da marca (Azul Orvya, sem distorção) e o escritório ao lado.
    const top = doc.y;
    const logo = brandLogo();
    const logoWidth = Math.round(LOGO_HEIGHT * LOGO_RATIO);
    if (logo) doc.image(logo, 48, top, { height: LOGO_HEIGHT });
    else doc.fillColor(C.primary).fontSize(16).font(F.medium).text('Orvya', 48, top, { lineBreak: false });
    if (opts.office) doc.fillColor(C.muted).fontSize(10).font(F.regular).text(opts.office, 48 + logoWidth + 14, top + 5, { width: width - logoWidth - 14, height: 12, ellipsis: true });
    doc.x = 48;
    doc.y = top + LOGO_HEIGHT + HEADER_GAP;
    doc.fillColor(C.text).fontSize(18).font(F.heading).text(opts.title);
    if (opts.subtitle) doc.fillColor(C.muted).fontSize(10).font(F.regular).text(opts.subtitle);
    doc.moveDown(0.6).strokeColor(C.border).moveTo(48, doc.y).lineTo(48 + width, doc.y).stroke().moveDown(0.8);

    for (const b of opts.blocks) {
      if (doc.y > doc.page.height - 100 && b.kind !== 'pageBreak') doc.addPage();
      switch (b.kind) {
        case 'heading':
          doc.moveDown(0.5).fillColor(C.text).font(F.heading).fontSize(12).text(b.text).moveDown(0.3);
          break;
        case 'text':
          doc.fillColor(b.muted ? C.muted : C.text).font(F.regular).fontSize(10).text(b.text, { width });
          break;
        case 'fields':
          for (const [k, v] of b.items) {
            doc.fillColor(C.muted).font(F.regular).fontSize(8).text(k.toUpperCase());
            doc.fillColor(C.text).fontSize(10).text(v && String(v).trim() ? String(v) : '—').moveDown(0.3);
          }
          break;
        case 'record': {
          // Ficha compacta: rótulos à esquerda, valores completos com quebra de linha.
          doc.font(F.regular).fontSize(9);
          const labelWidth = Math.min(132, Math.max(78, ...b.items.map(([label]) => doc.widthOfString(`${label}:`) + 8)));
          const valueWidth = width - labelWidth;
          const rows = b.items.map(([label, raw]) => {
            const value = raw?.trim() || '—';
            const labelHeight = doc.heightOfString(`${label}:`, { width: labelWidth - 6 });
            const height = Math.max(labelHeight, doc.heightOfString(value, { width: valueWidth }));
            return { label, value, labelHeight, height };
          });
          const height = rows.reduce((sum, row) => sum + row.height, 0) + 20;
          const bottom = doc.page.height - 60;
          // Mantém a ficha inteira quando ela cabe em uma página.
          if (height <= bottom - 48 && doc.y + height > bottom) doc.addPage();
          for (const row of rows) {
            if (doc.y + row.height > bottom && doc.y > 48) doc.addPage();
            const y = doc.y;
            const page = doc.page;
            doc.fillColor(C.muted).text(`${row.label}:`, 48, y, { width: labelWidth - 6 });
            doc.fillColor(C.text).text(row.value, 48 + labelWidth, y, { width: valueWidth });
            // Valores excepcionalmente longos podem continuar na página seguinte.
            if (doc.page === page) doc.y = Math.max(doc.y, y + row.labelHeight);
            doc.x = 48;
          }
          if (doc.y + 20 <= bottom) {
            doc.y += 10;
            doc.strokeColor(C.border).lineWidth(0.5).moveTo(48, doc.y).lineTo(48 + width, doc.y).stroke();
            doc.y += 10;
          }
          break;
        }
        case 'table': {
          const total = b.columns.reduce((a, c) => a + c.width, 0);
          const ws = b.columns.map((c) => (c.width / total) * width);
          const bottom = doc.page.height - 60;
          /** Tamanho do trecho que cabe na altura, sem cortar palavra (a fonte da linha já está escolhida). */
          const fitting = (text: string, cellWidth: number, room: number) => {
            const fits = (size: number) => doc.heightOfString(text.slice(0, size), { width: cellWidth }) <= room;
            let low = 0;
            let high = 1024;
            while (high < text.length && fits(high)) [low, high] = [high, high * 2];
            if (high >= text.length && fits(text.length)) return text.length;
            high = Math.min(high, text.length);
            while (high - low > 1) {
              const middle = Math.floor((low + high) / 2);
              if (fits(middle)) low = middle;
              else high = middle;
            }
            const space = text.slice(0, low).search(/\s\S*$/);
            return space > 0 ? space + 1 : Math.max(low, 1);
          };
          const drawRow = (cells: string[], header: boolean) => {
            const y = doc.y;
            const h = Math.max(...cells.map((t, i) => doc.font(header ? F.medium : F.regular).fontSize(header ? 8 : 9).heightOfString((t || ' ').slice(0, PAGE_CHARS), { width: ws[i] - 8 }))) + 8;
            if (y + h > bottom) {
              // Linha maior que uma página inteira: ocupa o resto desta e continua na seguinte.
              if (48 + h > bottom && bottom - y > 60) {
                // Sequência enorme sem espaço: medi-la inteira a cada corte levaria minutos.
                const texts = cells.map((t) => (t ?? '').replace(/\S{500}(?=\S)/g, '$& '));
                const cuts = texts.map((t, i) => fitting(t, ws[i] - 8, bottom - y - 9));
                drawRow(texts.map((t, i) => t.slice(0, cuts[i]).trimEnd()), header);
                return drawRow(texts.map((t, i) => t.slice(cuts[i]).trimStart()), header);
              }
              doc.addPage();
              return drawRow(cells, header);
            }
            if (header) doc.rect(48, y, width, h).fill(C.bg);
            let x = 48;
            cells.forEach((t, i) => {
              doc.fillColor(header ? C.muted : C.text).font(header ? F.medium : F.regular).fontSize(header ? 8 : 9)
                .text(t ?? '', x + 4, y + 4, { width: ws[i] - 8, align: b.columns[i].align ?? 'left' });
              x += ws[i];
            });
            doc.strokeColor(C.border).moveTo(48, y + h).lineTo(48 + width, y + h).stroke();
            doc.x = 48;
            doc.y = y + h;
          };
          drawRow(b.columns.map((c) => c.header.toUpperCase()), true);
          if (!b.rows.length) drawRow([b.columns.length ? 'Nenhum registro.' : ''].concat(b.columns.slice(1).map(() => '')), false);
          for (const r of b.rows) drawRow(r, false);
          doc.moveDown(0.5);
          break;
        }
        case 'spacer':
          doc.moveDown(1);
          break;
        case 'pageBreak':
          doc.addPage();
          break;
      }
    }
    const range = doc.bufferedPageRange();
    for (let i = range.start; i < range.start + range.count; i++) {
      doc.switchToPage(i);
      // O rodapé fica fora da área de conteúdo; não deve provocar uma nova página.
      const bottomMargin = doc.page.margins.bottom;
      doc.page.margins.bottom = 0;
      doc.fillColor(C.muted).fontSize(8).font(F.regular)
        .text(`Gerado pelo Orvya em ${new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })} — página ${i + 1} de ${range.count}`, 48, doc.page.height - 36, { width, align: 'center', lineBreak: false });
      doc.page.margins.bottom = bottomMargin;
    }
    doc.end();
  });
}
