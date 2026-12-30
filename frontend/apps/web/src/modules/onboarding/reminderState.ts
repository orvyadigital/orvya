import { useCallback, useSyncExternalStore } from 'react';

function laterUntil(key: string): number {
  try {
    return Number(localStorage.getItem(key)) || 0;
  } catch {
    return 0;
  }
}

/**
 * Estado de um lembrete do fim do menu: o modal aberto (vale entre o menu e o `AppShell`) e o "lembrar depois", que
 * esconde o lembrete por `laterMs` neste navegador, na chave `orvya.<name>.later.<usuário>`.
 */
export function createReminderState(name: string, laterMs: number) {
  const listeners = new Set<() => void>();
  let modalOpen = false;
  const emit = () => listeners.forEach((listener) => listener());
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };
  const subscribeStorage = (listener: () => void) => {
    const off = subscribe(listener);
    window.addEventListener('storage', listener);
    return () => {
      off();
      window.removeEventListener('storage', listener);
    };
  };
  const setOpen = (value: boolean) => {
    modalOpen = value;
    emit();
  };

  function useModalOpen() {
    return useSyncExternalStore(subscribe, () => modalOpen);
  }

  function useLater(userId: string) {
    const key = `orvya.${name}.later.${userId}`;
    const until = useSyncExternalStore(subscribeStorage, () => laterUntil(key));
    const remindLater = useCallback(() => {
      try {
        localStorage.setItem(key, String(Date.now() + laterMs));
      } catch {
        /* Sem armazenamento, vale até recarregar. */
      }
      emit();
    }, [key]);
    return [until > Date.now(), remindLater] as const;
  }

  return { open: () => setOpen(true), close: () => setOpen(false), useModalOpen, useLater };
}
