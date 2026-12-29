import { orvya } from '@/android/native';
import { derivedFile } from '@/lib/files';
import type { PdfCover } from './pdfCover';

export type { PdfCover } from './pdfCover';

/** Largura da imagem, que enche a tela de conferência de um celular. */
const WIDTH = 900;

/** O Android não mostra um PDF como foto: a parte nativa desenha a primeira página num arquivo do cache. */
export async function readCover(uri: string, name: string): Promise<PdfCover> {
  const target = await derivedFile(`capa ${name}.jpg`, new Uint8Array());
  return { uri: target, pages: await orvya.pdfCover(uri, target, WIDTH) };
}
