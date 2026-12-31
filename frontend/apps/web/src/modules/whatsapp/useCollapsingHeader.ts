import { useEffect, useRef } from 'react';
import { reducedMotion } from '@/lib/reducedMotion';

/** Sem `scrollend` (Safari antigo), a rolagem acabou quando passa este tempo sem se mover. */
const IDLE = 120;

/**
 * Topo que rola junto com a lista e nunca para pela metade, como a pesquisa no iPhone (31/12/2026, pedido do dono):
 * rolou para baixo, ele some por inteiro; voltou até ele, aparece por inteiro.
 */
export function useCollapsingHeader() {
  const scroller = useRef<HTMLDivElement>(null);
  const header = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    let rest = el.scrollTop;
    let touching = false;
    let timer: number | undefined;
    const settle = () => {
      // Com o dedo na tela, espera soltar.
      if (touching) return;
      const top = el.scrollTop;
      const hidden = Math.min(header.current?.offsetHeight ?? 0, el.scrollHeight - el.clientHeight);
      const down = top > rest;
      rest = top;
      // 1 px de folga: a posição da rolagem pode vir fracionada.
      if (top <= 1 || top >= hidden - 1) return;
      el.scrollTo({ top: down ? hidden : 0, behavior: reducedMotion() ? 'auto' : 'smooth' });
    };
    const later = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(settle, IDLE);
    };
    const native = 'onscrollend' in window;
    const hold = () => {
      touching = true;
    };
    const release = (event: TouchEvent) => {
      touching = event.touches.length > 0;
      if (!native) later();
    };
    // Os filtros também rolam, de lado; `scroll` e `scrollend` deles não sobem até aqui.
    if (native) el.addEventListener('scrollend', settle);
    else el.addEventListener('scroll', later, { passive: true });
    el.addEventListener('touchstart', hold, { passive: true });
    el.addEventListener('touchend', release);
    el.addEventListener('touchcancel', release);
    return () => {
      window.clearTimeout(timer);
      el.removeEventListener('scrollend', settle);
      el.removeEventListener('scroll', later);
      el.removeEventListener('touchstart', hold);
      el.removeEventListener('touchend', release);
      el.removeEventListener('touchcancel', release);
    };
  }, []);
  return { scroller, header };
}
