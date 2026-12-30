import { useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { CircleIconButton, Dropdown, Icon, type MenuItem } from '@orvya/ui';
import { useQuickAdd, type QuickAddContext } from '@/app/quickAdd';
import { Labeled, QuickAction, QuickActionBar } from '@/components/QuickActions';
import { usePerms } from '@/lib/auth';
import { SendMessageModal } from '@/modules/messages/SendMessageModal';
import { useOdsignEnabled } from '@/modules/odsign/api';
import { useWhatsAppSend } from '@/modules/whatsapp/useWhatsAppSend';

/**
 * O que mais se faz com um contato, a um clique: conversar, escrever e criar já ligado a ele. A mesma fila aparece na
 * prévia da lista e no cartão do contato da ficha, que ainda passa as etiquetas e, em `more`, o
 * que mais se cria a partir dele.
 */
export function ContactQuickActions({
  context,
  tagPicker,
  more,
}: {
  context: QuickAddContext & { contactId: string };
  /** O botão de etiquetas do contato, na mesma fila. */
  tagPicker?: ReactNode;
  more?: MenuItem[];
}) {
  const perms = usePerms();
  const quickAdd = useQuickAdd();
  const navigate = useNavigate();
  const odsign = useOdsignEnabled();
  const whatsapp = useWhatsAppSend();
  const [writing, setWriting] = useState(false);
  if (perms.readOnly) return null;
  const canCreate = perms.can('records.create');
  return (
    <QuickActionBar>
      {whatsapp.available && (
        <QuickAction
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
      <QuickAction
        icon="paper-plane"
        label="Enviar mensagem"
        text="Mensagem"
        onClick={() => setWriting(true)}
      />
      {perms.canCreateActivity('TASK') && (
        <QuickAction
          icon="check-square"
          label="Adicionar tarefa"
          text="Tarefa"
          onClick={() => quickAdd('TASK', context)}
        />
      )}
      {canCreate && (
        <QuickAction
          icon="comments"
          label="Adicionar atendimento"
          text="Atendimento"
          onClick={() => quickAdd('CONSULTATION', context)}
        />
      )}
      {perms.can('financial.access') && (
        <QuickAction
          icon="hand-holding-usd"
          label="Adicionar receita"
          text="Receita"
          onClick={() => quickAdd('FINANCIAL_IN', context)}
        />
      )}
      {odsign && (
        <QuickAction
          icon="odsign"
          label="Enviar para assinatura"
          text="Assinatura"
          onClick={() => navigate(`/app/odsign/new?contato=${encodeURIComponent(context.contactId)}`)}
        />
      )}
      {tagPicker && <Labeled text="Etiquetar">{tagPicker}</Labeled>}
      {more?.some((item) => item.label && !item.hidden) && (
        <Labeled text="Adicionar">
          <Dropdown
            align="end"
            trigger={(p) => (
              <CircleIconButton label="Adicionar ao contato" {...p}>
                <Icon name="plus" />
              </CircleIconButton>
            )}
            items={more}
          />
        </Labeled>
      )}
      {writing && <SendMessageModal contactId={context.contactId} onClose={() => setWriting(false)} />}
      {whatsapp.dialog}
    </QuickActionBar>
  );
}
