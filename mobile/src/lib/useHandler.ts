import { useCallback, useLayoutEffect, useRef } from 'react';

/**
 * A mesma função em todos os desenhos, que sempre faz o que está escrito no mais novo. Serve a gestos: eles guardam a função ao
 * serem montados, e trocá-la a cada desenho os refaria no meio do arrasto. Serve também ao que chega depois de uma espera, como
 * um arquivo, com a pessoa ainda preenchendo a tela. Só para o que acontece depois, nunca durante o desenho.
 */
export function useHandler<Args extends unknown[]>(
  handler: (...args: Args) => void,
): (...args: Args) => void {
  const newest = useRef(handler);
  useLayoutEffect(() => {
    newest.current = handler;
  });
  return useCallback((...args: Args) => newest.current(...args), []);
}
