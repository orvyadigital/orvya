import { useCallback, useState } from 'react';

const read = (key: string) => {
  try {
    const value = localStorage.getItem(key);
    return value === null ? null : value === '1';
  } catch {
    return null;
  }
};

/** Aberto ou fechado, lembrado neste navegador. Enquanto a pessoa não escolher, vale o `initial`. */
export function useStoredFlag(key: string, initial: boolean) {
  const [stored, setStored] = useState(() => read(key));
  const set = useCallback(
    (value: boolean) => {
      setStored(value);
      try {
        localStorage.setItem(key, value ? '1' : '0');
      } catch {
        /* Sem armazenamento, a escolha vale até sair da página. */
      }
    },
    [key],
  );
  return [stored ?? initial, set] as const;
}
