import { useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { CircleIconButton, Icon } from '@orvya/ui';
import type { IconName } from '@orvya/ui/icons';
import { useQuickAdd, type QuickAddContext } from '@/app/quickAdd';
import { usePerms } from '@/lib/auth';
import { SendMessageModal } from '@/modules/messages/SendMessageModal';
import { useOdsignEnabled } from '@/modules/odsign/api';
import { useWhatsAppSend } from '@/modules/whatsapp/useWhatsAppSend';

/** Botão redondo com o nome embaixo: a ação se lê sem passar o mouse. */
function Action({
  icon,
  label,
  text,
  disabled,
  onClick,
}: {
  icon: IconName;
  /** Nome acessível, com a ação inteira. */
  label: string;
  text: string;
  disabled?: boolean;
  onClick: () => void;
}): ReactNode {
  return (
    <div className="flex w-16 flex-col items-center gap-1">
      <CircleIconButton label={label} disabled={disabled} onClick={onClick}>
        <Icon name={icon} />
      </CircleIconButton>
      <span aria-hidden className="text-center text-xs leading-4 text-muted-foreground">
        {text}
      </span>
    </div>
  );
}

/**
 * O que mais se faz com um contato, a um clique: conversar, escrever e criar já ligado a ele. A mesma fila aparece na
 * prévia da lista e na Visão geral da ficha.
 */
export function ContactQuickActions({ context }: { context: QuickAddContext & { contactId: string } }) {
  const perms = usePerms();
  const quickAdd = useQuickAdd();
  const navigate = useNavigate();
  const odsign = useOdsignEnabled();
  const whatsapp = useWhatsAppSend();
  const [writing, setWriting] = useState(false);
  if (perms.readOnly) return null;
  const canCreate = perms.can('records.create');
  return (
    <div role="group" aria-label="Ações rápidas" className="flex flex-wrap gap-x-1 gap-y-3">
      {whatsapp.available && (
        <Action
          icon="whatsapp"
          label="Conversar pelo WhatsApp"
          text="WhatsApp"
          disabled={whatsapp.pending}
          onClick={() =>
            whatsapp.send({
              title: 'Abrir conversa',
              contactId: context.contactId,
              contactName: context.contactLabel,
            })
          }
        />
      )}
      <Action icon="paper-plane" label="Enviar mensagem" text="Mensagem" onClick={() => setWriting(true)} />
      {perms.canCreateActivity('TASK') && (
        <Action
          icon="check-square"
          label="Adicionar tarefa"
          text="Tarefa"
          onClick={() => quickAdd('TASK', context)}
        />
      )}
      {canCreate && (
        <Action
          icon="comments"
          label="Adicionar atendimento"
          text="Atendimento"
          onClick={() => quickAdd('CONSULTATION', context)}
        />
      )}
      {perms.can('financial.access') && (
        <Action
          icon="hand-holding-usd"
          label="Adicionar receita"
          text="Receita"
          onClick={() => quickAdd('FINANCIAL_IN', context)}
        />
      )}
      {odsign && (
        <Action
          icon="odsign"
          label="Enviar para assinatura"
          text="Assinatura"
          onClick={() => navigate(`/app/odsign/new?contato=${encodeURIComponent(context.contactId)}`)}
        />
      )}
      {writing && <SendMessageModal contactId={context.contactId} onClose={() => setWriting(false)} />}
      {whatsapp.dialog}
    </div>
  );
}
