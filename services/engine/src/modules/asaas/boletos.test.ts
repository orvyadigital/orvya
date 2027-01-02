import { expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { mergeBoletos } from './boletos';

async function slip(locked = false): Promise<Buffer> {
  const doc = await PDFDocument.create();
  doc.addPage();
  if (locked) doc.context.trailerInfo.Encrypt = doc.context.register(doc.context.obj({ Filter: 'Standard', V: 1, R: 2 }));
  return Buffer.from(await doc.save());
}

it('o boleto que não pôde ser lido ou está protegido entra nos que faltaram, sem folha em branco', async () => {
  const { pdf, failed } = await mergeBoletos([
    { id: 'lido', pdf: await slip() },
    { id: 'protegido', pdf: await slip(true) },
    { id: 'ilegivel', pdf: Buffer.from('texto') },
  ]);
  expect(failed).toEqual(['protegido', 'ilegivel']);
  expect((await PDFDocument.load(pdf)).getPageCount()).toBe(1);
  await expect(mergeBoletos([{ id: 'protegido', pdf: await slip(true) }])).rejects.toMatchObject({ code: 'BOLETO_UNAVAILABLE' });
});
