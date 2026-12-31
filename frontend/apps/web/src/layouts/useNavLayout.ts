import { useCallback, useMemo } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useToast } from '@orvya/ui';
import { api, errorMessage } from '@/lib/api';
import { ME_KEY, useMe, type Me } from '@/lib/auth';
import { resolveNav, type NavLayout } from './navLayout';

/** Um envio por vez: das mudanças feitas enquanto ele não volta, só a última segue. */
let pending: { navigation: NavLayout | null } | null = null;
let sending = false;

/** O menu da pessoa e a função que o muda: vale na hora e fica salvo na conta. `null` volta ao padrão. */
export function useNavLayout() {
  const qc = useQueryClient();
  const toast = useToast();
  const saved = useMe().preferences?.navigation;
  const nav = useMemo(() => resolveNav(saved), [saved]);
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
  return [nav, change] as const;
}
