import { useCallback, useMemo } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useToast } from '@orvya/ui';
import { api, errorMessage } from '@/lib/api';
import { ME_KEY, useMe, type Me } from '@/lib/auth';
import { defaultNav, resolveNav, type NavLayout } from './navLayout';

/** Um envio por vez: das mudanças feitas enquanto ele não volta, só a última segue. */
let pending: { navigation: NavLayout | null } | null = null;
let sending = false;

/** O menu da pessoa, a função que o muda (vale na hora e fica salvo na conta; `null` volta ao padrão) e o padrão da conta. */
export function useNavLayout() {
  const qc = useQueryClient();
  const toast = useToast();
  const me = useMe();
  const saved = me.preferences?.navigation;
  const base = defaultNav(me.user.id);
  const nav = useMemo(() => resolveNav(saved, base), [saved, base]);
  const change = useCallback(
    async (navigation: NavLayout | null) => {
      qc.setQueryData<Me | null>(ME_KEY, (me) =>
        me?.preferences ? { ...me, preferences: { ...me.preferences, navigation } } : me,
      );
      pending = { navigation };
      if (sending) return;
      sending = true;
      try {
        while (pending) {
          const body: { navigation: NavLayout | null } = pending;
          pending = null;
          await api.put('/me/preferences', body);
        }
      } catch (error) {
        pending = null;
        toast.error(errorMessage(error));
      } finally {
        sending = false;
      }
    },
    [qc, toast],
  );
  return [nav, change, base] as const;
}
