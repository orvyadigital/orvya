import { useMe } from '@/lib/auth';
import { OabArt } from '@/layouts/cardArt';
import { ReminderCard, type ReminderProps } from './ReminderCard';
import { openWelcomeOab, useWelcomeOabAllowed, useWelcomeOabLater } from './welcomeOabState';

/** O lembrete aparece? Enquanto as boas-vindas estiverem pendentes, para quem pode informar a OAB e fora do "Lembrar depois". */
export function useWelcomeOabReminder() {
  const me = useMe();
  const allowed = useWelcomeOabAllowed();
  const [later, remindLater] = useWelcomeOabLater(me.user.id);
  return { visible: allowed && !!me.user.welcomeOabPending && !later, remindLater };
}

/**
 * Lembrete das boas-vindas no fim do menu, no desenho dos cards de novidades do Chatwoot (`DeckCard`): "Cadastrar OAB"
 * abre o modal (que também tem o "Não tenho OAB") e "Dispensar" lembra daqui a uma semana. Na pilha do fim do menu
 * (`spot`), a pilha faz a saída animada (`onDismiss`) e o clique na borda o traz para a frente (`onFront`). Não abre nada
 * sozinho. No menu recuado vira um ícone.
 */
export function WelcomeOabReminder({ onDismiss, ...deck }: ReminderProps) {
  const { visible, remindLater } = useWelcomeOabReminder();
  if (!visible) return null;
  return (
    <ReminderCard
      slot="welcome-oab-reminder"
      compactSlot="welcome-oab-compact"
      title="Cadastre sua OAB"
      description="Trazemos os processos em que você atua."
      hint="Cadastre sua OAB para trazermos os processos em que você atua"
      actionLabel="Cadastrar OAB"
      art={<OabArt />}
      icon="id-card"
      onOpen={openWelcomeOab}
      onDismiss={onDismiss ?? remindLater}
      {...deck}
    />
  );
}
