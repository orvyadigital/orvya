import { Icon, IconButton } from '@orvya/ui';
import { useWhatsAppSend } from '@/modules/whatsapp/useWhatsAppSend';
import type { ActivityDetail } from './api';
import { activityReminderMessage, activityReminderUrl } from './reminder';

/**
 * Lembrete pelo WhatsApp do escritório (29/12/2026, pedido do dono): abre a conversa do cliente do processo ou do contato
 * da atividade com o texto na caixa, sem enviar, ou deixa escolher a conversa. Sem número conectado, abre a página do
 * próprio WhatsApp.
 * Ícone pequeno no alto à direita do título do modal (24/12/2026, pedido do dono): cinza escuro, num círculo de 18 px
 * em cinza claro, com uma camada invisível que aumenta a área de clique. No hover e no foco, fundo verde do WhatsApp,
 * ícone branco e um leve aumento (31/12/2026, pedido do dono).
 */
export function ActivityReminderButton({ activity }: { activity: ActivityDetail }) {
  const whatsapp = useWhatsAppSend();
  return (
    <>
      <IconButton
        label="Lembrar pelo WhatsApp"
        disabled={whatsapp.pending}
        aria-busy={whatsapp.pending || undefined}
        className="no-fill relative size-4.5! min-w-0 rounded-full! border-0 bg-[color-mix(in_srgb,var(--foreground)_10%,var(--background))]! p-0 text-secondary-foreground! after:absolute after:-inset-1 after:content-[''] transition-[background-color,color,scale]! duration-250! ease-out! not-disabled:hover:bg-whatsapp! not-disabled:hover:text-(--identity-primary-foreground)! focus-visible:bg-whatsapp! focus-visible:text-(--identity-primary-foreground)! motion-safe:not-disabled:hover:scale-115 motion-safe:focus-visible:scale-115 pointer-coarse:after:-inset-2.5 [&_:is(svg,[data-symbol])]:size-3!"
        onClick={() =>
          whatsapp.send(
            {
              title: 'Enviar lembrete',
              subject: 'O lembrete',
              text: activityReminderMessage(activity),
              contactId: activity.contact?.id,
              contactName: activity.contact?.name,
              matterId: activity.matter?.id,
            },
            () => window.open(activityReminderUrl(activity), '_blank', 'noopener,noreferrer'),
          )
        }
      >
        <Icon name="whatsapp" />
      </IconButton>
      {whatsapp.dialog}
    </>
  );
}
