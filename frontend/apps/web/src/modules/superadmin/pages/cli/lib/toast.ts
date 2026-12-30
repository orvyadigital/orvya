import { reactive } from './reactive';

export interface Toast {
  id: number;
  kind: 'success' | 'error' | 'info';
  message: string;
}

/** Quanto um aviso fica na tela. */
const SHOWN = 6000;
let seq = 0;
export const toasts = reactive<Toast[]>([]);

/** Tempo que falta de cada aviso e o relógio dele (parado enquanto o mouse ou o foco estão no aviso). */
const timers = new Map<number, { left: number; started: number; handle?: ReturnType<typeof setTimeout> }>();

function start(id: number) {
  const t = timers.get(id);
  if (!t || t.handle) return;
  t.started = Date.now();
  t.handle = setTimeout(() => dismiss(id), t.left);
}

export function toast(message: string, kind: Toast['kind'] = 'success'): void {
  // O mesmo aviso de novo substitui o anterior.
  const same = toasts.find((t) => t.message === message && t.kind === kind);
  if (same) dismiss(same.id);
  const id = ++seq;
  toasts.push({ id, kind, message });
  timers.set(id, { left: SHOWN, started: 0 });
  start(id);
}

/**
 * Segura o aviso enquanto a pessoa está nele (mouse em cima ou o foco no Fechar): sem isso, quem lê devagar o via sumir no
 * meio (WCAG 2.2.1). `release` retoma o tempo que faltava (no mínimo 2 s).
 */
export function hold(id: number): void {
  const t = timers.get(id);
  if (!t?.handle) return;
  clearTimeout(t.handle);
  t.handle = undefined;
  t.left = Math.max(t.left - (Date.now() - t.started), 0);
}

export function release(id: number): void {
  const t = timers.get(id);
  if (!t || t.handle) return;
  t.left = Math.max(t.left, 2000);
  start(id);
}

export function dismiss(id: number): void {
  const t = timers.get(id);
  if (t?.handle) clearTimeout(t.handle);
  timers.delete(id);
  const i = toasts.findIndex((x) => x.id === id);
  if (i >= 0) toasts.splice(i, 1);
}
