import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';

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
  const blob = q.data?.blob;
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!blob) return setUrl(null);
    const created = URL.createObjectURL(blob);
    setUrl(created);
    return () => URL.revokeObjectURL(created);
  }, [blob]);
  return {
    url,
    blob: blob ?? null,
    name: q.data?.name,
    loading: q.isFetching,
    error: q.error,
    refetch: q.refetch,
  };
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
