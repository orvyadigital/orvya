import { useOdsAction } from '../client';
import { useOdsConfirm } from '../ui';
import { offText, type IntegrationItem } from './catalog';
import type { Credential } from './types';

type Credentials = Partial<Record<string, Credential>>;

/** Salvar, testar, ligar e desligar uma integração. `refetch` relê a página também quando a ação falha: o teste fica gravado. */
export function useIntegrationActions(envFallback: Record<string, boolean>, refetch: () => Promise<unknown>) {
  const { run, pending, errors, clearError } = useOdsAction();
  const ask = useOdsConfirm();
  const save = async (type: string, active: boolean, credentials: Credentials) => {
    const ok = !!(await run('PUT', `/integracoes/${type}`, { active, credentials }));
    if (ok) await refetch();
    return ok;
  };
  return {
    pending,
    errors,
    clearError,
    save,
    test: async (type: string, options: { to?: string; url?: string } = {}) => {
      const result = await run(
        'POST',
        `/integracoes/${type}/testar`,
        { to: options.to?.trim() || null, url: options.url?.trim() || null },
        { loading: 'Testando…' },
      );
      await refetch();
      return !!result;
    },
    /** Ligar leva junto o que foi digitado; desligar pede a confirmação e muda só a situação. */
    toggle: async (x: IntegrationItem, credentials: Credentials = {}) => {
      if (!x.i.active) return save(x.type, true, credentials);
      const confirmed = await ask({
        title: `Desligar ${x.name}?`,
        body: [
          offText(x.type, !!envFallback[x.type]),
          'As credenciais continuam salvas. Para voltar, ligue de novo.',
        ],
        confirm: 'Desligar',
        danger: true,
      });
      return confirmed && save(x.type, false, {});
    },
  };
}
