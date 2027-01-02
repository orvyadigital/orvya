import { useMutation } from '@tanstack/react-query';
import { useToast } from '@orvya/ui';
import { api, errorMessage } from '@/lib/api';
import { useMe, usePerms, useRefreshMe } from '@/lib/auth';
import { createReminderState } from './reminderState';

/**
 * Boas-vindas pela OAB: o lembrete do fim do menu (`WelcomeOabReminder`) abre o modal do `WelcomeOabHost`, que fica no
 * `AppShell` (o menu do celular fecha ao abrir, e o modal não pode sumir com ele). Sem a OAB no endereço, nada abre
 * sozinho na tela. "Lembrar depois" esconde o lembrete por uma semana, neste navegador.
 */
export const {
  open: openWelcomeOab,
  close: closeWelcomeOab,
  useModalOpen: useWelcomeOabModalOpen,
  useLater: useWelcomeOabLater,
} = createReminderState('welcome-oab', 7 * 24 * 60 * 60 * 1000);

/** Quem pode informar a OAB: fora de impersonação, num escritório que edita, com cadastro e a busca automática ligada. */
export function useWelcomeOabAllowed() {
  const me = useMe();
  const perms = usePerms();
  return (
    !me.impersonation &&
    !!me.tenant &&
    !me.tenant.readOnly &&
    perms.can('records.create') &&
    perms.feature('lawsuitSearch')
  );
}

/** "Não tenho OAB": o servidor encerra as boas-vindas e o lembrete não volta em nenhum aparelho. */
export function useDeclineWelcomeOab() {
  const refresh = useRefreshMe();
  const toast = useToast();
  return useMutation({
    mutationFn: () => api.del('/lawsuit-monitors/welcome-oab'),
    onSuccess: async () => {
      closeWelcomeOab();
      toast.success('Tudo bem! Quando quiser, busque seus processos em Buscar processos.');
      await refresh();
    },
    onError: (error) => toast.error(errorMessage(error)),
  });
}
