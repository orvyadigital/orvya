import { useNavigate } from 'react-router-dom';
import { ContactPeek } from '@/components/RowPeek';
import { useQuickAdd, type QuickAddContext } from '@/app/quickAdd';
import { usePerms } from '@/lib/auth';
import { useOdsignEnabled } from '@/modules/odsign/api';
import { ContactQuickActions } from './ContactQuickActions';
import { ContactTimeline } from './ContactTimeline';

/**
 * Visão geral da ficha: as ações rápidas e a linha do tempo à esquerda; à direita, o que está em aberto com o contato, com
 * o "Adicionar" em cada bloco, para o que se cria daqui já nascer ligado a ele.
 */
export function ContactOverview({ context }: { context: QuickAddContext & { contactId: string } }) {
  const perms = usePerms();
  const quickAdd = useQuickAdd();
  const navigate = useNavigate();
  const odsign = useOdsignEnabled();
  const canCreate = !perms.readOnly && perms.can('records.create');
  return (
    <div className="grid min-w-0 grid-cols-1 items-start gap-8 xl:grid-cols-[minmax(0,1fr)_24rem]">
      <div className="flex min-w-0 flex-col gap-6">
        <ContactQuickActions context={context} />
        <ContactTimeline contactId={context.contactId} />
      </div>
      <ContactPeek
        id={context.contactId}
        add={{
          activity:
            !perms.readOnly && perms.canCreateActivity('TASK') ? () => quickAdd('TASK', context) : undefined,
          matter: canCreate ? () => quickAdd('MATTER', context) : undefined,
          consultation: canCreate ? () => quickAdd('CONSULTATION', context) : undefined,
          charge:
            !perms.readOnly && perms.can('financial.access')
              ? () => quickAdd('FINANCIAL_IN', context)
              : undefined,
          signature:
            !perms.readOnly && odsign
              ? () => navigate(`/app/odsign/new?contato=${encodeURIComponent(context.contactId)}`)
              : undefined,
        }}
      />
    </div>
  );
}
