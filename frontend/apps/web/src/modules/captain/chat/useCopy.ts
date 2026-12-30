import { useEffect, useState } from 'react';
import { COPY_DONE_MS, copyText, useToast } from '@orvya/ui';

/** Copia com o aviso de sempre (copyText) e mostra o ✓ por um instante. O texto só é montado no clique. */
export function useCopy(text: () => string, message: string) {
  const toast = useToast();
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!done) return;
    const timer = setTimeout(() => setDone(false), COPY_DONE_MS);
    return () => clearTimeout(timer);
  }, [done]);
  const copy = async () => {
    if (await copyText(text(), toast, message)) setDone(true);
  };
  return [done, copy] as const;
}
