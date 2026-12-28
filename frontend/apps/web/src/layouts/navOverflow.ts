import { useCallback, useLayoutEffect, useState } from 'react';

/** Espaço entre os itens do menu (`gap-px`). */
const GAP = 1;

/**
 * Quantos itens, do começo, cabem na altura disponível. Quando nem todos cabem, reserva a linha do item "Mais", que abre
 * os demais. `heights` traz a altura de cada item (a do grupo aberto inclui os subitens).
 */
export function fittingCount(heights: number[], available: number, more: number) {
  const total = heights.reduce((sum, height) => sum + height + GAP, -GAP);
  if (total <= available) return heights.length;
  let used = more;
  let count = 0;
  while (count < heights.length && used + heights[count] + GAP <= available) used += heights[count++] + GAP;
  return count;
}

/**
 * Mede o lugar do menu lateral: a altura livre para os itens (`available`) e a de um item (`row`). Acompanha a janela, o
 * menu recolhido e os avisos do fim do menu, que dividem a mesma coluna. Sem medida (fora da tela), devolve `null`, e todos os
 * itens aparecem.
 */
export function useNavSpace() {
  const [list, setList] = useState<HTMLUListElement | null>(null);
  const [space, setSpace] = useState<{ available: number; row: number } | null>(null);
  const measure = useCallback(() => {
    const content = list?.closest<HTMLElement>('[data-sidebar="content"]');
    const row = list?.querySelector<HTMLElement>('[data-sidebar="menu-button"]')?.offsetHeight ?? 0;
    if (!content || !row || !content.clientHeight) return;
    const style = getComputedStyle(content);
    const padding = (parseFloat(style.paddingTop) || 0) + (parseFloat(style.paddingBottom) || 0);
    const available = content.clientHeight - padding;
    setSpace((now) => (now?.available === available && now.row === row ? now : { available, row }));
  }, [list]);
  useLayoutEffect(() => {
    const content = list?.closest<HTMLElement>('[data-sidebar="content"]');
    if (!list || !content) return;
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(content);
    observer.observe(list);
    return () => observer.disconnect();
  }, [list, measure]);
  return { ref: setList, space };
}
