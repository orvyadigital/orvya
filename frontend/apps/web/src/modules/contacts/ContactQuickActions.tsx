import { useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { CircleIconButton, Dropdown, Icon, type MenuItem } from '@orvya/ui';
import type { IconName } from '@orvya/ui/icons';
import { useQuickAdd, type QuickAddContext } from '@/app/quickAdd';
import { usePerms } from '@/lib/auth';
import { SendMessageModal } from '@/modules/messages/SendMessageModal';
import { useOdsignEnabled } from '@/modules/odsign/api';
import { useWhatsAppSend } from '@/modules/whatsapp/useWhatsAppSend';

/** O nome da ação embaixo do botão redondo: ela se lê sem passar o mouse. Numa linha só: o que não cabe vira "…". */
const Labeled = ({ text, children }: { text: string; children: ReactNode }) => (
  <div className="flex min-w-0 flex-col items-center gap-1">
    {children}
    <span aria-hidden className="w-full truncate px-0.5 text-center text-xs leading-4 text-muted-foreground">
      {text}
    </span>
  </div>
);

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
    <Labeled text={text}>
      <CircleIconButton label={label} disabled={disabled} onClick={onClick}>
        <Icon name={icon} />
      </CircleIconButton>
    </Labeled>
  );
}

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
    <div
      role="group"
      aria-label="Ações rápidas"
      className="grid grid-cols-[repeat(auto-fill,minmax(3.75rem,1fr))] gap-y-3"
    >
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
    </div>
  );
}
