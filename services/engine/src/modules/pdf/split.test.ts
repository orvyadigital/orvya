import { expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { splitPdf } from './split';
import { AppError } from '../../core/errors';

async function pdfWith(pages: number): Promise<Buffer> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pages; i++) doc.addPage([200, 200 + i]);
  return Buffer.from(await doc.save());
}

it('separa cada intervalo num PDF próprio, na ordem pedida', async () => {
  const { totalPages, segments } = await splitPdf(await pdfWith(6), [{ from: 4, to: 6 }, { from: 1, to: 1 }, { from: 2, to: 3 }]);
  expect(totalPages).toBe(6);
  expect(segments.map((s) => [s.from, s.to, s.pages])).toEqual([[4, 6, 3], [1, 1, 1], [2, 3, 2]]);
  const first = await PDFDocument.load(segments[0].pdf);
  expect(first.getPageCount()).toBe(3);
  // A página 4 (altura 203) abre o primeiro segmento.
  expect(Math.round(first.getPage(0).getHeight())).toBe(203);
});

it('recusa intervalo fora do PDF, informando o total de páginas', async () => {
  await expect(splitPdf(await pdfWith(2), [{ from: 2, to: 3 }])).rejects.toBeInstanceOf(AppError);
  await expect(splitPdf(await pdfWith(2), [{ from: 2, to: 3 }])).rejects.toMatchObject({ details: { fieldErrors: [{ path: 'ranges', message: 'O PDF tem 2 páginas: o intervalo 2-3 fica fora dele.' }] } });
});

it('o mesmo PDF pode ser separado de mais de um jeito, e o pequeno, de todos', async () => {
  const whole = { from: 1, to: 101 };
  expect((await splitPdf(await pdfWith(101), [whole, whole, whole])).segments).toHaveLength(3);
  expect((await splitPdf(await pdfWith(2), Array.from({ length: 60 }, () => ({ from: 1, to: 2 })))).segments).toHaveLength(60);
});

it('recusa intervalos que somam muito mais páginas que o PDF', async () => {
  const whole = { from: 1, to: 101 };
  await expect(splitPdf(await pdfWith(101), [whole, whole, whole, { from: 7, to: 7 }])).rejects.toMatchObject({
    details: { fieldErrors: [{ path: 'ranges', message: 'Os intervalos somam 304 páginas, e o PDF tem 101. Retire os repetidos.' }] },
  });
});

it('para quando os arquivos separados passam do tamanho que cabe na resposta', async () => {
  const pdf = await pdfWith(3);
  const ranges = [{ from: 1, to: 1 }, { from: 2, to: 2 }, { from: 3, to: 3 }];
  const size = (await splitPdf(pdf, ranges)).segments.reduce((sum, s) => sum + s.pdf.length, 0);
  // O tamanho varia alguns bytes com a data gravada no PDF: os limites ficam longe dele.
  expect((await splitPdf(pdf, ranges, size * 2)).segments).toHaveLength(3);
  await expect(splitPdf(pdf, ranges, Math.floor(size / 2))).rejects.toMatchObject({ code: 'VALIDATION_ERROR', details: { fieldErrors: [{ path: 'ranges' }] } });
});

it('recusa o PDF protegido, em vez de devolver páginas em branco', async () => {
  const doc = await PDFDocument.create();
  doc.addPage();
  doc.context.trailerInfo.Encrypt = doc.context.register(doc.context.obj({ Filter: 'Standard', V: 1, R: 2 }));
  await expect(splitPdf(Buffer.from(await doc.save()), [{ from: 1, to: 1 }])).rejects.toMatchObject({
    details: { fieldErrors: [{ path: 'file', message: 'O PDF está protegido por senha ou contra edição. Envie uma cópia sem a proteção.' }] },
  });
});

it('recusa arquivo que não é PDF', async () => {
  await expect(splitPdf(Buffer.from('texto'), [{ from: 1, to: 1 }])).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
});
