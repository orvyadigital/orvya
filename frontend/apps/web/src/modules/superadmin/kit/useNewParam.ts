import { useSearchParams } from 'react-router-dom';

/** Criação aberta pelo endereço (`?new=<kind>`), para o link direto; abrir e fechar não entram no histórico. */
export function useNewParam(kind: string) {
  const [params, setParams] = useSearchParams();
  const setOpen = (open: boolean) =>
    setParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        if (open) next.set('new', kind);
        else next.delete('new');
        return next;
      },
      { replace: true },
    );
  return [params.get('new') === kind, setOpen] as const;
}
