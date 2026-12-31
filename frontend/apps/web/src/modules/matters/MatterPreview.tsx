import { useQueryClient } from '@tanstack/react-query';
import { dedupeCourtParts, formatCnj, MATTER_TYPE_LABEL } from '@orvya/shared';
import { Badge } from '@orvya/ui';
import { useQuickAdd, type QuickAddContext } from '@/app/quickAdd';
import { QuickAction, QuickActionBar } from '@/components/QuickActions';
import { PreviewDrawer, PreviewLine } from '@/components/RecordPreview';
import { MatterPeek } from '@/components/RowPeek';
import { usePerms } from '@/lib/auth';
import { date } from '@/lib/format';
import { useMembers } from '@/lib/lookups';
import { TagChips } from '../tags/TagChips';
import type { MatterListItem } from './types';

/** O processo pelo número, como na lista: o do tribunal ou, sem ele, o da ficha. */
export const matterName = (m: Pick<MatterListItem, 'cnjNumber' | 'recordNumber'>) =>
  m.cnjNumber ? formatCnj(m.cnjNumber) : `Ficha ${m.recordNumber}`;

/** Juízo sem trecho repetido: registros antigos podem trazer a vara duas vezes (formulário + captura). */
export const matterForum = (m: Pick<MatterListItem, 'forum'>) =>
  m.forum ? dedupeCourtParts(m.forum.split(' / ')).join(' / ') : '';

/** Classe do processo ou, no extrajudicial sem classe, o tipo. */
export const matterClass = (m: Pick<MatterListItem, 'actionType' | 'type'>) =>
  m.actionType ?? (m.type === 'CASE' ? MATTER_TYPE_LABEL.CASE : '—');

/** Prévia do processo numa gaveta, sem sair da lista: ações rápidas, dados principais, o que está em aberto e as partes. */
export function MatterPreview({ matter: m, onClose }: { matter: MatterListItem; onClose: () => void }) {
  const qc = useQueryClient();
  const perms = usePerms();
  const quickAdd = useQuickAdd();
  const { name } = useMembers();
  const context: QuickAddContext = {
    matterId: m.id,
    matterLabel: m.title,
    contactId: m.clientIds[0],
    contactLabel: m.clientNames[0],
    onSaved: () => void qc.invalidateQueries({ queryKey: ['matters'] }),
  };
  const can = (type: 'DEADLINE' | 'HEARING' | 'TASK') => !perms.readOnly && perms.canCreateActivity(type);
  const forum = matterForum(m);
  const responsible = m.responsibleTeamName ?? (m.responsibleId ? name(m.responsibleId) : null);
  return (
    <PreviewDrawer
      name={matterName(m)}
      badge={
        <Badge status tone={m.status === 'ACTIVE' ? 'success' : 'neutral'}>
          {m.status === 'ACTIVE' ? 'Ativo' : 'Encerrado'}
        </Badge>
      }
      extra={m.tags?.length ? <TagChips tags={m.tags} max={3} /> : undefined}
      open={{ label: 'Abrir processo', to: `/app/matters/${m.id}` }}
      onClose={onClose}
    >
      <p className="m-0 text-sm text-foreground [overflow-wrap:anywhere]">{m.title}</p>
      {!perms.readOnly && (
        <QuickActionBar>
          {can('DEADLINE') && (
            <QuickAction
              icon="calendar-check"
              label="Adicionar prazo"
              text="Prazo"
              onClick={() => quickAdd('DEADLINE', context)}
            />
          )}
          {can('HEARING') && (
            <QuickAction
              icon="gavel"
              label="Adicionar audiência"
              text="Audiência"
              onClick={() => quickAdd('HEARING', context)}
            />
          )}
          {can('TASK') && (
            <QuickAction
              icon="check-square"
              label="Adicionar tarefa"
              text="Tarefa"
              onClick={() => quickAdd('TASK', context)}
            />
          )}
          <QuickAction
            icon="comments"
            label="Adicionar atendimento"
            text="Atendimento"
            onClick={() => quickAdd('CONSULTATION', context)}
          />
          <QuickAction
            icon="file-alt"
            label="Adicionar documento"
            text="Documento"
            onClick={() => quickAdd('DOCUMENT_FILE', context)}
          />
        </QuickActionBar>
      )}
      <dl className="m-0">
        <PreviewLine label="Classe" wrap>
          {matterClass(m)}
        </PreviewLine>
        {m.subject && (
          <PreviewLine label="Assunto" wrap>
            {m.subject}
          </PreviewLine>
        )}
        {forum && (
          <PreviewLine label="Juízo" wrap>
            {forum}
          </PreviewLine>
        )}
        <PreviewLine label="Último andamento">{m.lastMovementAt ? date(m.lastMovementAt) : '—'}</PreviewLine>
        {responsible && <PreviewLine label="Responsável">{responsible}</PreviewLine>}
      </dl>
      <MatterPeek
        id={m.id}
        add={{ deadline: can('DEADLINE') ? () => quickAdd('DEADLINE', context) : undefined }}
      />
    </PreviewDrawer>
  );
}
