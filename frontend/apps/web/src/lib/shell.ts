import { useLayoutEffect, useSyncExternalStore } from 'react';

/**
 * Moldura em uso: o app dos escritórios ou o Console admin. O `data-shell` do <html> liga o desenho dos dois
 * (styles/rhea.css) e as cores de cada um (app-rhea.css e superadmin-rhea.css), também nas gavetas, nos menus e nos
 * avisos, que são renderizados fora da moldura. O portal do cliente e as telas públicas não têm moldura e não mudam.
 */
export type ShellName = 'app' | 'superadmin';

const listeners = new Set<() => void>();
const changed = () => listeners.forEach((listener) => listener());

/** Liga o desenho da moldura enquanto ela está montada. */
export function useShell(name: ShellName) {
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.dataset.shell = name;
    changed();
    return () => {
      if (root.dataset.shell !== name) return;
      delete root.dataset.shell;
      changed();
    };
  }, [name]);
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
const current = () => (document.documentElement.dataset.shell as ShellName | undefined) ?? null;

/** A moldura montada agora, para o que fica fora dela (avisos, confirmações e o visualizador de documentos). */
export function useCurrentShell(): ShellName | null {
  return useSyncExternalStore(subscribe, current, () => null);
}
