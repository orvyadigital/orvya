import { useState } from 'react';
import type { ActivityStatus } from '@orvya/shared';
import { Badge, CircleIconButton, COLUMN_WIDTH, Icon, Table } from '@orvya/ui';
import { AddButton } from '@/components/AddButton';
import { ErrorCard } from '@/components/ErrorCard';
import { SettingsActions } from '@/components/SettingsSection';
import { usePerms } from '@/lib/auth';
import { TagDot } from '@/modules/tags/TagChips';
import { useStages, type Stage } from './api';
import { StageModal } from './StageModal';
import { useStageActions } from './useStageActions';

const SITUATION: Record<ActivityStatus, string> = {
  OPEN: 'A concluir',
  DONE: 'Concluída',
  CANCELED: 'Cancelada',
};

/** Configurações › Status do Kanban (02/01/2027): as colunas do quadro, na ordem dele. As mesmas ações do quadro. */
export default function StagesSettings() {
  const { readOnly } = usePerms();
  const query = useStages();
  const stages = query.data ?? [];
  const { shift, remove, pending } = useStageActions(stages);
  const [editing, setEditing] = useState<Stage | 'new' | null>(null);
  return (
    <>
      <SettingsActions>
        <AddButton label="Adicionar status" disabled={readOnly} onClick={() => setEditing('new')} />
      </SettingsActions>
      {query.isError ? (
        <ErrorCard error={query.error} onRetry={() => void query.refetch()} />
      ) : (
        <Table<Stage>
          caption="Status do Kanban"
          rows={stages}
          loading={query.isLoading}
          rowKey={(stage) => stage.id}
          onRowClick={readOnly ? undefined : setEditing}
          columns={[
            {
              key: 'name',
              header: 'Status',
              width: COLUMN_WIDTH.primary,
              render: (stage) => (
                <span className="flex min-w-0 items-center gap-2">
                  <TagDot color={stage.color} />
                  <span className="list-title truncate">{stage.name}</span>
                  {stage.isDefault && <Badge>Padrão</Badge>}
                </span>
              ),
            },
            { key: 'status', header: 'Situação', render: (stage) => SITUATION[stage.status] },
          ]}
          actions={(stage) => {
            const index = stages.findIndex(({ id }) => id === stage.id);
            return (
              <>
                <CircleIconButton
                  label="Mover para cima"
                  disabled={readOnly || pending || index === 0}
                  onClick={() => shift(index, -1)}
                >
                  <Icon name="arrow-up" />
                </CircleIconButton>
                <CircleIconButton
                  label="Mover para baixo"
                  disabled={readOnly || pending || index === stages.length - 1}
                  onClick={() => shift(index, 1)}
                >
                  <Icon name="arrow-down" />
                </CircleIconButton>
                <CircleIconButton label="Editar status" disabled={readOnly} onClick={() => setEditing(stage)}>
                  <Icon name="edit" />
                </CircleIconButton>
                <CircleIconButton
                  label="Excluir status"
                  // O padrão de cada situação recebe as atividades dos que saem.
                  title={stage.isDefault ? 'O status padrão da situação não pode ser excluído.' : undefined}
                  disabled={readOnly || pending || stage.isDefault}
                  onClick={() => void remove(stage)}
                >
                  <Icon name="trash-alt" />
                </CircleIconButton>
              </>
            );
          }}
        />
      )}
      {editing && (
        <StageModal stage={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />
      )}
    </>
  );
}
