import { Button, Icon, IconButton, Tooltip } from '@orvya/ui';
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
 * `outlined`, no "Calendário de conteúdo": o círculo branco com borda de 32 px dos botões da barra dele.
 */
export function ActivityReminderButton({
  activity,
  outlined,
}: {
  activity: ActivityDetail;
  outlined?: boolean;
}) {
  const whatsapp = useWhatsAppSend();
  const label = 'Lembrar pelo WhatsApp';
  const send = () =>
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
    );
  const props = { disabled: whatsapp.pending, 'aria-busy': whatsapp.pending || undefined, onClick: send };
  if (outlined)
    return (
      <>
        <Tooltip content={label}>
          <Button {...props} variant="filter" size="icon-sm" className="size-8! shrink-0" aria-label={label}>
            {/* O logo ocupa a caixa inteira; os ícones de traço ao lado, 20 das 22 partes dela. */}
            <Icon name="whatsapp" className="scale-[0.91]" />
          </Button>
        </Tooltip>
        {whatsapp.dialog}
      </>
    );
  return (
    <>
      <IconButton
        {...props}
        label={label}
        className="no-fill relative size-4.5! min-w-0 rounded-full! border-0 bg-[color-mix(in_srgb,var(--foreground)_10%,var(--background))]! p-0 text-secondary-foreground! after:absolute after:-inset-1 after:content-[''] transition-[background-color,color,scale]! duration-250! ease-out! not-disabled:hover:bg-whatsapp! not-disabled:hover:text-(--identity-primary-foreground)! focus-visible:bg-whatsapp! focus-visible:text-(--identity-primary-foreground)! motion-safe:not-disabled:hover:scale-115 motion-safe:focus-visible:scale-115 pointer-coarse:after:-inset-2.5 [&_:is(svg,[data-symbol])]:size-3!"
      >
        <Icon name="whatsapp" />
      </IconButton>
      {whatsapp.dialog}
    </>
  );
}
