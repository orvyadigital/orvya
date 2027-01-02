import { useCallback } from 'react';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useToast } from '@orvya/ui';
import { api, errorMessage } from '@/lib/api';
import { ME_KEY, type Me } from '@/lib/auth';

/**
 * Escolhas de tela salvas na conta (`preferences.widgetsConfig`), que valem em qualquer computador. O servidor só guarda
 * booleanos: uma chave por opção, com a escolhida em `true`.
 */
type Config = Record<string, boolean> | null | undefined;
const keyOf = (name: string, choice: string) => `home_pref_${name}_${choice}`;

export const readPreference = <T extends string>(config: Config, name: string, choices: readonly T[]) =>
  choices.find((choice) => config?.[keyOf(name, choice)] === true);

/** Um envio por vez: o que muda enquanto ele não volta segue junto no próximo, na ordem em que a pessoa escolheu. */
let pending: Record<string, boolean> = {};
let sending = false;
async function flush(qc: QueryClient, onError: (error: unknown) => void) {
  if (sending || !Object.keys(pending).length) return;
  const widgetsConfig = pending;
  pending = {};
  sending = true;
  try {
    await api.put('/me/preferences', { widgetsConfig });
  } catch (error) {
    onError(error);
  } finally {
    sending = false;
  }
  // Depois do último envio, a conta é lida de novo: a escolha interrompe a leitura que estava em andamento.
  if (Object.keys(pending).length) void flush(qc, onError);
  else void qc.invalidateQueries({ queryKey: ME_KEY });
}

export function useSavePreference() {
  const qc = useQueryClient();
  const toast = useToast();
  return useCallback(
    <T extends string>(name: string, choices: readonly T[], next: T) => {
      const changes = Object.fromEntries(choices.map((choice) => [keyOf(name, choice), choice === next]));
      // Uma leitura da conta já em andamento traria de volta a escolha anterior.
      void qc.cancelQueries({ queryKey: ME_KEY }).then(() =>
        qc.setQueryData<Me | null>(ME_KEY, (current) =>
          current?.preferences
            ? {
                ...current,
                preferences: {
                  ...current.preferences,
                  widgetsConfig: { ...current.preferences.widgetsConfig, ...changes },
                },
              }
            : current,
        ),
      );
      // No acesso do suporte só para leitura, a escolha vale na tela e não vai para a conta: o servidor a recusaria.
      if (qc.getQueryData<Me | null>(ME_KEY)?.impersonation?.mode === 'READ_ONLY') return;
      pending = { ...pending, ...changes };
      void flush(qc, (error) => toast.error(errorMessage(error), { id: 'account-preference' }));
    },
    [qc, toast],
  );
}
