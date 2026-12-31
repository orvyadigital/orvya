import { useState } from 'react';
import { useMe } from '@/lib/auth';
import { todayIso } from '@/lib/format';

/**
 * A abertura do Início aparece uma vez por dia em cada aba: pedidas as atividades, voltar ao Início mostra a lista direto;
 * no dia seguinte ou em outra aba, a abertura volta. O dia pedido fica no `sessionStorage`, por pessoa.
 */
export function useDayOpening() {
  const key = `orvya.workspace.day:${useMe().user.id}`;
  const today = todayIso();
  const [opened, setOpened] = useState(() => {
    try {
      return sessionStorage.getItem(key);
    } catch {
      return null;
    }
  });
  return {
    closed: opened !== today,
    open: () => {
      setOpened(today);
      try {
        sessionStorage.setItem(key, today);
      } catch {
        /* Sem armazenamento, vale enquanto a página estiver aberta. */
      }
    },
  };
}
