import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { ActivityStatus } from '@orvya/shared';
import { Field, RadioGroup } from '@orvya/ui';
import { api } from '@/lib/api';
import { NameColorModal } from '@/modules/tags/NameColorModal';
import { invalidateStages, type Stage } from './api';

const SITUATIONS: { value: ActivityStatus; label: string }[] = [
  { value: 'OPEN', label: 'A concluir' },
  { value: 'DONE', label: 'Concluída' },
  { value: 'CANCELED', label: 'Cancelada' },
];

/** Cadastro e edição de um status do quadro. A situação a que ele pertence só se escolhe ao criar. */
export function StageModal({ stage, onClose }: { stage?: Stage; onClose: () => void }) {
  const qc = useQueryClient();
  const [status, setStatus] = useState<ActivityStatus>('OPEN');
  return (
    <NameColorModal
      initial={stage}
      title={stage ? 'Editar status' : 'Adicionar status'}
      inputId="stage-name"
      hint="Ex.: Em revisão, Aguardando cliente, Protocolar."
      savingText={stage ? 'Salvando status…' : 'Adicionando status…'}
      savedText={stage ? 'Status atualizado.' : 'Status adicionado.'}
      save={(values) =>
        stage ? api.put(`/crm/stages/${stage.id}`, values) : api.post('/crm/stages', { ...values, status })
      }
      onSaved={() => invalidateStages(qc)}
      onClose={onClose}
      extra={(disabled) =>
        !stage && (
          <Field
            label="Situação"
            hint="Como as atividades deste status contam na agenda, nos avisos e nos relatórios. Não muda depois."
          >
            <RadioGroup<ActivityStatus>
              ariaLabel="Situação"
              value={status}
              onChange={setStatus}
              disabled={disabled}
              options={SITUATIONS}
            />
          </Field>
        )
      }
    />
  );
}
