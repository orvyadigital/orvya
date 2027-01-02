import { Icon, Tooltip } from '@orvya/ui';
import type { IconName } from '@orvya/ui/icons';
import { cn } from '@orvya/ui/lib/utils';
import type { Message } from './api';

export type SentStatus = Exclude<Message['status'], 'RECEIVED'>;

/**
 * Situação de uma mensagem enviada. O azul é o de "lida" do WhatsApp, na cor do Orvya; no balão, que já é azul, cada situação
 * tem um tom de cinza (`data-status`, em styles/whatsapp.css).
 */
export const STATUS: Record<SentStatus, { label: string; icon: IconName; className?: string }> = {
  SENDING: { label: 'Enviando', icon: 'clock' },
  SENT: { label: 'Enviada', icon: 'check' },
  DELIVERED: { label: 'Entregue', icon: 'check-double' },
  READ: { label: 'Lida', icon: 'check-double', className: 'text-(--wa-blue)' },
  PLAYED: { label: 'Ouvida', icon: 'check-double', className: 'text-(--wa-blue)' },
  FAILED: { label: 'Não enviada', icon: 'exclamation-circle', className: 'text-destructive' },
  UNCONFIRMED: { label: 'Envio não confirmado', icon: 'question-circle', className: 'text-warning' },
};

/** O sinal da situação, no balão e na lista de conversas. A classe só muda o tamanho e a posição. */
export function MessageStatus({ status, className }: { status: SentStatus; className?: string }) {
  const { label, icon, className: tone } = STATUS[status];
  return (
    <>
      <Tooltip content={label}>
        <span aria-hidden data-status={status} className={cn('flex shrink-0', tone, className)}>
          <Icon name={icon} />
        </span>
      </Tooltip>
      <span className="sr-only">{label}</span>
    </>
  );
}
