import { useUrlFilters } from './useUrlFilters';

/** Colunas escondidas da lista: parâmetro `cols` da URL, com as chaves separadas por vírgula. */
export function useHiddenColumns() {
  const { get, set } = useUrlFilters();
  return {
    hidden: get('cols').split(',').filter(Boolean),
    setHidden: (next: string[]) => set({ cols: next.join(',') }),
  };
}
