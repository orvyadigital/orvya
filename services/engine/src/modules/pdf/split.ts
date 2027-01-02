import { PDFDocument } from 'pdf-lib';
import { Errors } from '../../core/errors';

export interface SplitRange {
  from: number;
  to: number;
}

export interface SplitSegment extends SplitRange {
  pages: number;
  pdf: Buffer;
}

/** Os segmentos esperam juntos na memória até a resposta sair: o dobro do maior PDF que se pode enviar. */
const MAX_OUTPUT_BYTES = 60 * 1024 * 1024;

/**
 * Segmentador de PDF das utilidades previdenciárias (RGPS Utilidades › Segmentador PDF): copia cada intervalo de
 * páginas, na ordem pedida, para um PDF próprio. O arquivo não sai do Orvya.
 */
export async function splitPdf(bytes: Buffer, ranges: SplitRange[], maxOutputBytes = MAX_OUTPUT_BYTES): Promise<{ totalPages: number; segments: SplitSegment[] }> {
  let source: PDFDocument;
  try {
    source = await PDFDocument.load(bytes, { ignoreEncryption: true });
  } catch {
    throw Errors.field('file', 'Não foi possível abrir o PDF. Confira se o arquivo não está corrompido.');
  }
  // A pdf-lib abre o PDF protegido, mas não o decifra: as páginas copiadas sairiam em branco.
  if (source.isEncrypted) throw Errors.field('file', 'O PDF está protegido por senha ou contra edição. Envie uma cópia sem a proteção.');
  const totalPages = source.getPageCount();
  const outside = ranges.find((r) => r.from < 1 || r.to < r.from || r.to > totalPages);
  if (outside) {
    throw Errors.field('ranges', `O PDF tem ${totalPages} ${totalPages === 1 ? 'página' : 'páginas'}: o intervalo ${outside.from}-${outside.to} fica fora dele.`);
  }
  // A folga permite separar o mesmo PDF de mais de um jeito, e o PDF pequeno, de todos.
  const pages = ranges.reduce((sum, r) => sum + r.to - r.from + 1, 0);
  if (pages > Math.max(totalPages * 3, 300)) {
    throw Errors.field('ranges', `Os intervalos somam ${pages} páginas, e o PDF tem ${totalPages}. Retire os repetidos.`);
  }
  const segments: SplitSegment[] = [];
  let size = 0;
  for (const range of ranges) {
    const out = await PDFDocument.create();
    const indices = Array.from({ length: range.to - range.from + 1 }, (_, i) => range.from - 1 + i);
    for (const page of await out.copyPages(source, indices)) out.addPage(page);
    const pdf = Buffer.from(await out.save());
    // Imagem ou fonte usada em várias páginas vai inteira em cada segmento: a conta das páginas não basta.
    size += pdf.length;
    if (size > maxOutputBytes) {
      throw Errors.field('ranges', `Os arquivos separados passam de ${Math.round(maxOutputBytes / 1024 / 1024)} MB ao todo. Peça menos intervalos por vez.`);
    }
    segments.push({ ...range, pages: indices.length, pdf });
  }
  return { totalPages, segments };
}
