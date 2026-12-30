import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useToast } from '@orvya/ui';
import { api, errorMessage } from '@/lib/api';
import type { Message } from './api';

/** Endereço do arquivo da mensagem. O mesmo em toda a conversa: o que já foi baixado não é pedido de novo. */
export const mediaPath = (messageId: string) => `/whatsapp/messages/${messageId}/media`;

/**
 * Arquivo da API como endereço local (`blob:`): a rota exige o contexto do escritório no cabeçalho, que uma `<img>` não
 * manda. O endereço é liberado quando o componente sai da tela.
 */
export function useMedia(path: string | null, enabled = true) {
  const q = useQuery({
    queryKey: ['whatsapp', 'media', path],
    queryFn: ({ signal }) => api.file(path!, undefined, 'arquivo', signal),
    enabled: !!path && enabled,
    staleTime: Infinity,
    gcTime: 5 * 60_000,
    retry: 1,
  });
  const blob = q.data?.blob ?? null;
  return {
    url: useBlobUrl(blob),
    blob,
    name: q.data?.name,
    loading: q.isFetching,
    error: q.error,
    refetch: q.refetch,
  };
}

/** Endereço local do arquivo, liberado quando ele muda ou o componente sai da tela. */
export function useBlobUrl(blob: Blob | null): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!blob) return setUrl(null);
    const created = URL.createObjectURL(blob);
    setUrl(created);
    return () => URL.revokeObjectURL(created);
  }, [blob]);
  return url;
}

/** Baixa o arquivo da mensagem para o computador. */
export function useDownload(message: Pick<Message, 'id' | 'media'>) {
  const toast = useToast();
  return useMutation({
    mutationFn: () => api.download(mediaPath(message.id), { download: 1 }, message.media?.name ?? 'arquivo'),
    onError: (e) => toast.error(errorMessage(e)),
  });
}

/** Verdadeiro desde a primeira vez que o elemento chega perto da área visível: a foto só é buscada quando vai aparecer. */
export function useSeen<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (seen || !el) return;
    if (typeof IntersectionObserver === 'undefined') return setSeen(true);
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) setSeen(true);
      },
      { rootMargin: '300px' },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [seen]);
  return { ref, seen };
}
