import { useNavigate } from 'react-router-dom';
import { ContactPeek } from '@/components/RowPeek';
import { useQuickAdd, type QuickAddContext } from '@/app/quickAdd';
import { usePerms } from '@/lib/auth';
import { useOdsignEnabled } from '@/modules/odsign/api';

/**
 * Coluna da direita da ficha: o que está em aberto com o contato, com o "Adicionar" em cada cartão, para o que se cria
 * daqui já nascer ligado a ele.
 */
export function ContactOpenItems({ context }: { context: QuickAddContext & { contactId: string } }) {
  const perms = usePerms();
  const quickAdd = useQuickAdd();
  const navigate = useNavigate();
  const odsign = useOdsignEnabled();
  const canCreate = !perms.readOnly && perms.can('records.create');
  return (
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
  );
}
