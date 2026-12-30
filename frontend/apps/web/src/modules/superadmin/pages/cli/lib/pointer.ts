import type { PointerEvent } from 'react';

/** Arrasta uma divisória: `move` recebe cada posição do ponteiro até ele ser solto. */
export function followPointer(
  e: PointerEvent<HTMLElement>,
  move: (m: globalThis.PointerEvent) => void,
): void {
  e.preventDefault();
  const handle = e.currentTarget;
  handle.setPointerCapture(e.pointerId);
  handle.addEventListener('pointermove', move);
  handle.addEventListener('lostpointercapture', () => handle.removeEventListener('pointermove', move), {
    once: true,
  });
}
