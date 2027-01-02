import { useEffect, useRef } from 'react';

/**
 * O navegador devolveu a página da memória: quem saiu para outro endereço e usou o Voltar a encontra como a deixou, com o
 * botão ainda ocupado. `restored` o libera.
 */
export function usePageRestored(restored: () => void) {
  const latest = useRef(restored);
  latest.current = restored;
  useEffect(() => {
    const onShow = (event: PageTransitionEvent) => {
      if (event.persisted) latest.current();
    };
    window.addEventListener('pageshow', onShow);
    return () => window.removeEventListener('pageshow', onShow);
  }, []);
}
