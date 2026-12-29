import { useEffect, useState } from 'react';
import { drawPage, openPdf } from '@/components/document-viewer/pdf';
import { useBlobUrl } from './useMedia';

/** Acima disso, a prévia não compensa o que baixa: fica só o cartão do documento. */
const MAX_BYTES = 5 * 1_048_576;

export const hasCover = (
  name: string | null | undefined,
  mime: string | null | undefined,
  size: number | null | undefined,
) => (mime === 'application/pdf' || /\.pdf$/i.test(name ?? '')) && size != null && size <= MAX_BYTES;

/** Primeira página do PDF, na largura pedida, e quantas ele tem. Sem arquivo, não faz nada. */
export function usePdfCover(blob: Blob | null, width: number) {
  const [cover, setCover] = useState<{ image: Blob; pages: number } | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setCover(null);
    setFailed(false);
    if (!blob) return;
    let closed = false;
    void (async () => {
      let close: (() => unknown) | undefined;
      try {
        const task = await openPdf(blob);
        close = () => task.destroy();
        const pdf = await task.promise;
        const page = await pdf.getPage(1);
        if (closed) return;
        const canvas = document.createElement('canvas');
        await drawPage(page, canvas, width / page.getViewport({ scale: 1 }).width).task.promise;
        const image = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/png'));
        canvas.width = canvas.height = 0;
        if (!image) throw new Error('Sem imagem da página');
        if (!closed) setCover({ image, pages: pdf.numPages });
      } catch {
        // Com senha ou danificado: fica sem a prévia.
        if (!closed) setFailed(true);
      } finally {
        void close?.();
      }
    })();
    return () => {
      closed = true;
    };
  }, [blob, width]);
  return { url: useBlobUrl(cover?.image ?? null), pages: cover?.pages, failed };
}

export const pageCount = (pages: number) => (pages === 1 ? '1 página' : `${pages} páginas`);
