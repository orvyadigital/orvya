import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Document, Packer, Paragraph } from 'docx';
import PizZip from 'pizzip';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { docxToPdf } from './docx-pdf';

let dir: string;
const saved = { LIBREOFFICE_PATH: process.env.LIBREOFFICE_PATH, ENCRYPTION_KEY: process.env.ENCRYPTION_KEY };
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'orvya-conversor-'));
  // Conversor falso: devolve no "PDF" o ambiente e o arquivo que recebeu.
  const fake = join(dir, 'libreoffice');
  await writeFile(fake, '#!/bin/sh\nfor last; do :; done\n{ printf "%%PDF-1.7\\n"; env; cat "$last"; } > "$(dirname "$last")/document.pdf"\n');
  await chmod(fake, 0o755);
  process.env.LIBREOFFICE_PATH = fake;
  process.env.ENCRYPTION_KEY = 'segredo-que-nao-pode-sair';
});
afterEach(async () => {
  process.env.LIBREOFFICE_PATH = saved.LIBREOFFICE_PATH;
  process.env.ENCRYPTION_KEY = saved.ENCRYPTION_KEY;
  await rm(dir, { recursive: true, force: true });
});

it('não entrega ao conversor o ambiente da API', async () => {
  const bytes = await Packer.toBuffer(new Document({ sections: [{ children: [new Paragraph('Contrato')] }] }));
  const env = (await docxToPdf(bytes)).toString();
  expect(env).toContain('PATH=');
  expect(env).not.toContain('segredo-que-nao-pode-sair');
  expect(env).not.toContain('ENCRYPTION_KEY');
  expect(env).not.toContain('DATABASE_URL');
});

it('conversão que falha deixa a causa no registro', async () => {
  await writeFile(process.env.LIBREOFFICE_PATH!, '#!/bin/sh\necho "sem espaço no disco" >&2\nexit 3\n');
  const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const bytes = await Packer.toBuffer(new Document({ sections: [{ children: [new Paragraph('Contrato')] }] }));
  await expect(docxToPdf(bytes)).rejects.toMatchObject({ code: 'PDF_CONVERSION_FAILED' });
  expect(log).toHaveBeenCalledWith(expect.stringContaining('[docx-pdf]'), expect.objectContaining({ code: 3, detail: expect.stringContaining('sem espaço no disco') }));
  log.mockRestore();
});

it('converte o arquivo já sem a ligação com o modelo .dotx', async () => {
  const zip = new PizZip(await Packer.toBuffer(new Document({ sections: [{ children: [new Paragraph('Contrato')] }] })));
  const office = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  zip.file('word/settings.xml', `<w:settings xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="${office}"><w:attachedTemplate r:id="rId1"/></w:settings>`);
  zip.file('word/_rels/settings.xml.rels', `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${office}/attachedTemplate" Target="file:///C:/Modelos/Timbrado.dotx" TargetMode="External"/></Relationships>`);
  // Sem compressão, o caminho apareceria inteiro no que o conversor recebe.
  const received = (await docxToPdf(zip.generate({ type: 'nodebuffer', compression: 'STORE' }))).toString('latin1');
  expect(received).toContain('word/document.xml');
  expect(received).not.toContain('Timbrado.dotx');
});
