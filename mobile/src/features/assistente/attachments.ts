import { extensionOf, type PickedFile } from '@/lib/file-rules';
import { ApiError } from '@/lib/errors';
import { isOnDevice } from './readFile';

const MB = 1024 * 1024;
/** Tipos que o Orvya IA lê. */
const IMAGES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
const PDF = 'application/pdf';
const TEXTS = ['text/plain', 'text/markdown', 'text/csv', 'application/json', 'text/xml', 'application/xml'];
/** Arquivo de texto chega muitas vezes sem tipo, ou com o do sistema: a extensão decide. */
const TEXT_BY_EXTENSION: Record<string, string> = {
  txt: 'text/plain',
  md: 'text/markdown',
  markdown: 'text/markdown',
  csv: 'text/csv',
  json: 'application/json',
  xml: 'application/xml',
};

/** Limites do servidor: quantos arquivos, quantos MB em cada um e quantos somados. */
export const MAX_FILES = 4;
const megabytes = (mime: string) => (IMAGES.includes(mime) ? 5 : mime === PDF ? 10 : 1);
const MAX_TOTAL = 20;
/**
 * A foto maior que isto vai reduzida: a da câmera tem vários megas, que demoram no sinal do celular, e o Orvya IA lê a
 * imagem em até uns 1.600 pontos.
 */
const PHOTO = 1.4 * MB;

/** Formatos para o seletor de arquivos. */
export const ACCEPT = [
  ...IMAGES,
  PDF,
  ...Object.keys(TEXT_BY_EXTENSION).map((extension) => `.${extension}`),
].join();

/** Tipo aceito do arquivo; vazio quando o Orvya IA não o lê. */
const typeOf = ({ mime, name }: PickedFile): string | null =>
  [...IMAGES, PDF, ...TEXTS].find((type) => type === mime) ?? TEXT_BY_EXTENSION[extensionOf(name)] ?? null;

export const isPhoto = (file: PickedFile) => file.mime.startsWith('image/');

const total = (files: PickedFile[]) => files.reduce((sum, file) => sum + file.size, 0);

/** Tamanho de cada uma das `photos` fotos que ainda vão entrar. */
export const roomFor = (current: PickedFile[], photos: number) =>
  Math.min(PHOTO, (MAX_TOTAL * MB - total(current)) / photos);

/** Confere os arquivos novos diante dos que já estão na caixa. Devolve os aceitos e o motivo do primeiro recusado. */
export function checkFiles(
  current: PickedFile[],
  files: PickedFile[],
): { accepted: PickedFile[]; error: string | null } {
  const accepted: PickedFile[] = [];
  let error: string | null = null;
  for (const file of files) {
    const mime = typeOf(file);
    const chosen = [...current, ...accepted];
    if (!mime)
      error ??= `«${file.name}»: o Orvya IA lê imagens (PNG, JPEG, WebP, GIF), PDF e arquivos de texto.`;
    else if (chosen.length >= MAX_FILES) error ??= `Anexe até ${MAX_FILES} arquivos por mensagem.`;
    else if (file.size > megabytes(mime) * MB) error ??= `«${file.name}» passa de ${megabytes(mime)} MB.`;
    else if (total(chosen) + file.size > MAX_TOTAL * MB)
      error ??= `Os anexos passam de ${MAX_TOTAL} MB juntos.`;
    else accepted.push({ ...file, mime });
  }
  return { accepted, error };
}

/** Os anexos, conferidos na hora do envio: o que o sistema já apagou do aparelho pareceria falta de internet. */
export function onDevice(files: PickedFile[]): PickedFile[] {
  if (files.every((file) => isOnDevice(file.uri))) return files;
  throw new ApiError(0, 'ATTACHMENTS_UNREADABLE', 'Não foi possível ler os arquivos anexados.');
}
