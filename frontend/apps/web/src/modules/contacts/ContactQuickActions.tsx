import { useNavigate } from 'react-router-dom';
import { useQuickAdd, type QuickAddContext } from '@/app/quickAdd';
import { QuickAction, QuickActionBar } from '@/components/QuickActions';
import { usePerms } from '@/lib/auth';
import { useOdsignEnabled } from '@/modules/odsign/api';
import { useWhatsAppSend } from '@/modules/whatsapp/useWhatsAppSend';

/**
 * O que mais se faz com um contato, a um clique: conversar e criar já ligado a ele. Fica na prévia da
 * lista; na ficha, as mesmas ações estão no cabeçalho (`ContactHero`).
 */
export function ContactQuickActions({ context }: { context: QuickAddContext & { contactId: string } }) {
  const perms = usePerms();
  const quickAdd = useQuickAdd();
  const navigate = useNavigate();
  const odsign = useOdsignEnabled();
  const whatsapp = useWhatsAppSend();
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
      {whatsapp.dialog}
    </QuickActionBar>
  );
}
