import { useMe } from '@/lib/auth';
import { PhoneArt } from '@/layouts/cardArt';
import { openPhoneReminder, usePhoneReminderAllowed, usePhoneReminderLater } from './phoneReminderState';
import { ReminderCard, type ReminderProps } from './ReminderCard';

/** O lembrete aparece? Para quem está sem celular na conta e fora do "Dispensar" dos últimos 30 dias. */
export function usePhoneReminder() {
  const me = useMe();
  const allowed = usePhoneReminderAllowed();
  const [later, remindLater] = usePhoneReminderLater(me.user.id);
  return { visible: allowed && !later, remindLater };
}

/**
 * Lembrete do celular no fim do menu, no desenho dos cards de novidades do Chatwoot (`DeckCard`): "Informar celular"
 * abre o modal do perfil e "Dispensar" lembra daqui a 30 dias. Na pilha do fim do menu (`spot`), a pilha faz a saída
 * animada (`onDismiss`) e o clique na borda o traz para a frente (`onFront`). Não abre nada sozinho nem trava o uso.
 * No menu recuado vira um ícone.
 */
export function PhoneReminder({ onDismiss, ...deck }: ReminderProps) {
  const { visible, remindLater } = usePhoneReminder();
  if (!visible) return null;
  return (
    <ReminderCard
      slot="phone-reminder"
      compactSlot="phone-reminder-compact"
      title="Informe seu celular"
      description="Para falarmos com você sobre a sua conta."
      hint="Informe seu celular para falarmos com você sobre a sua conta"
      actionLabel="Informar celular"
      art={<PhoneArt />}
      icon="mobile"
      onOpen={openPhoneReminder}
      onDismiss={onDismiss ?? remindLater}
      {...deck}
    />
  );
}
