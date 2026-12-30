import { useMe } from '@/lib/auth';
import { createReminderState } from './reminderState';

/**
 * Celular opcional no cadastro (12/2026): quem entrou sem número vê o lembrete do fim do menu (`PhoneReminder`), que
 * abre o modal do `PhoneHost` (no `AppShell`, para o menu do celular poder fechar sem levar o modal com ele). Nada
 * abre sozinho na tela e nada trava o uso: salvar o celular faz o lembrete sumir pela verdade do servidor (`me`).
 * "Dispensar" esconde o lembrete por 30 dias, neste navegador.
 */
export const {
  open: openPhoneReminder,
  close: closePhoneReminder,
  useModalOpen: usePhoneReminderModalOpen,
  useLater: usePhoneReminderLater,
} = createReminderState('phone-reminder', 30 * 24 * 60 * 60 * 1000);

/** Quem vê o lembrete: fora de impersonação e sem celular na conta — inclusive quem entrou por convite. */
export function usePhoneReminderAllowed() {
  const me = useMe();
  return !me.impersonation && !me.user.phone;
}
