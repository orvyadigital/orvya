import { useQuery } from '@tanstack/react-query';
import { localFile, type FileRequest } from '@/lib/files';
import { readCover } from './pdfCover';

/** Acima disso, a capa não compensa o que baixa: fica só o cartão do documento, como no app web. */
const MAX_BYTES = 5 * 1_048_576;

export const hasCover = (
  name: string | null | undefined,
  mime: string | null | undefined,
  size: number | null | undefined,
) => (mime === 'application/pdf' || /\.pdf$/i.test(name ?? '')) && size != null && size <= MAX_BYTES;

/** A capa de um PDF: do que está no aparelho (`uri`) ou no servidor, que é baixado antes (`request`). `null`: não tem. */
export function usePdfCover(key: string, source: { uri: string } | { request: FileRequest } | null) {
  return useQuery({
    queryKey: ['whatsapp-capa', key],
    queryFn: async () => {
      const uri = 'uri' in source! ? source.uri : await localFile(source!.request);
      return readCover(uri, key.replace(/[^\w-]+/g, '').slice(-60));
    },
    enabled: !!source,
    staleTime: Infinity,
    retry: false,
  });
}
