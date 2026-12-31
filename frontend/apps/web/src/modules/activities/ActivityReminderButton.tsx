import { Button, Icon, Tooltip } from '@orvya/ui';
import { useWhatsAppSend } from '@/modules/whatsapp/useWhatsAppSend';
import type { ActivityDetail } from './api';
import { activityReminderMessage, activityReminderTemplate, activityReminderUrl } from './reminder';

/**
 * Lembrete pelo WhatsApp do escritório (29/12/2026, pedido do dono): abre a conversa do cliente do processo ou do contato
 * da atividade com o texto na caixa, sem enviar, ou deixa escolher a conversa. Nos números da API oficial, a pessoa escolhe
 * o contato e confere o modelo aprovado, já preenchido (31/12/2026, pedido do dono). Sem número conectado, abre a página
 * do próprio WhatsApp.
 * Ao lado do título, no círculo branco com borda de 32 px dos botões da barra do calendário (31/12/2026, pedido do dono).
 */
export function ActivityReminderButton({ activity }: { activity: ActivityDetail }) {
  const whatsapp = useWhatsAppSend();
  const label = 'Lembrar pelo WhatsApp';
  const send = () =>
    whatsapp.send(
      {
        title: 'Enviar lembrete',
        subject: 'O lembrete',
        text: activityReminderMessage(activity),
        template: (templates) => activityReminderTemplate(activity, templates),
        contactId: activity.contact?.id,
        contactName: activity.contact?.name,
        matterId: activity.matter?.id,
      },
      () => window.open(activityReminderUrl(activity), '_blank', 'noopener,noreferrer'),
    );
  return (
    <>
      <Tooltip content={label}>
        <Button
          variant="filter"
          size="icon-sm"
          className="size-8! shrink-0"
          aria-label={label}
          disabled={whatsapp.pending}
          aria-busy={whatsapp.pending || undefined}
          onClick={send}
        >
          {/* O logo ocupa a caixa inteira; os ícones de traço ao lado, 20 das 22 partes dela. */}
          <Icon name="whatsapp" className="scale-[0.91]" />
        </Button>
      </Tooltip>
      {whatsapp.dialog}
    </>
  );
}
