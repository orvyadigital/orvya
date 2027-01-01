import { useState } from 'react';

const same = (a: unknown, b: unknown) => String(a ?? '') === String(b ?? '');

/**
 * Rascunho por cima do que está salvo: só o que a pessoa mudou fica aqui, e o que chega do servidor aparece nos outros
 * campos sem apagar o que ela digitou.
 */
export function useOdsDraft<T extends object>(saved: T) {
  const [draft, setDraft] = useState<Partial<T>>({});
  const changed = Object.fromEntries(
    Object.entries(draft).filter(([key, value]) => !same(value, saved[key as keyof T])),
  ) as Partial<T>;
  return {
    values: { ...saved, ...draft },
    changed,
    dirty: Object.keys(changed).length > 0,
    set: (patch: Partial<T>) => setDraft((current) => ({ ...current, ...patch })),
    unset: (key: keyof T) =>
      setDraft((current) => {
        const next = { ...current };
        delete next[key];
        return next;
      }),
    reset: () => setDraft({}),
  };
}
