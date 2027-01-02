import { useCallback, useMemo } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useToast } from '@orvya/ui';
import { api, errorMessage } from '@/lib/api';
import { ME_KEY, useMe, type Me } from '@/lib/auth';
import { resolveNav, type NavLayout } from './navLayout';

/** Um envio por vez: das mudanças feitas enquanto ele não volta, só a última segue. */
let pending: { navigation: NavLayout | null } | null = null;
let sending = false;

/** O menu da pessoa e a função que o muda (vale na hora e fica salvo na conta; `null` volta ao padrão). */
export function useNavLayout() {
  const qc = useQueryClient();
  const toast = useToast();
  const me = useMe();
  const saved = me.preferences?.navigation;
  const nav = useMemo(() => resolveNav(saved), [saved]);
  const change = useCallback(
    async (navigation: NavLayout | null) => {
      const show = (value: unknown) =>
        qc.setQueryData<Me | null>(ME_KEY, (me) =>
          me?.preferences ? { ...me, preferences: { ...me.preferences, navigation: value } } : me,
        );
      // Uma leitura da conta já em andamento traria de volta o menu anterior; ela é refeita no fim.
      await qc.cancelQueries({ queryKey: ME_KEY });
      // O que está salvo na conta: volta para a tela se o envio falhar.
      let stored = qc.getQueryData<Me | null>(ME_KEY)?.preferences?.navigation;
      show(navigation);
      pending = { navigation };
      if (sending) return;
      sending = true;
      try {
        while (pending) {
          const body: { navigation: NavLayout | null } = pending;
          pending = null;
          // A API ainda pede a lista de grupos, que o menu não usa mais: segue vazia.
          await api.put('/me/preferences', {
            navigation: body.navigation && { ...body.navigation, groups: [] },
          });
          stored = body.navigation;
        }
      } catch (error) {
        pending = null;
        show(stored);
        toast.error(errorMessage(error));
      } finally {
        sending = false;
        void qc.invalidateQueries({ queryKey: ME_KEY });
      }
    },
    [qc, toast],
  );
  return [nav, change] as const;
}
