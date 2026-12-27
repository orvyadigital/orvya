import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ActivityStatus } from '@orvya/shared';
import { Field, FormStack, Modal, ModalActions, RadioGroup, TextInput, useToast } from '@orvya/ui';
import { api, ApiError, errorMessage } from '@/lib/api';
import { TAG_COLORS, type TagColor } from '@/modules/tags/api';
import { TagDot } from '@/modules/tags/TagChips';
import { invalidateStages, type Stage } from './api';

const SITUATIONS: { value: ActivityStatus; label: string }[] = [
  { value: 'OPEN', label: 'A concluir' },
  { value: 'DONE', label: 'Concluída' },
  { value: 'CANCELED', label: 'Cancelada' },
];

/** Cadastro e edição de um status do quadro. A situação a que ele pertence só se escolhe ao criar. */
export function StageModal({ stage, onClose }: { stage?: Stage; onClose: () => void }) {
  const toast = useToast();
  const qc = useQueryClient();
  const [name, setName] = useState(stage?.name ?? '');
  const [color, setColor] = useState<TagColor>(stage?.color ?? 'blue');
  const [status, setStatus] = useState<ActivityStatus>(stage?.status ?? 'OPEN');
  const [error, setError] = useState<string>();
  const save = useMutation({
    mutationFn: () =>
      stage
        ? api.put<Stage>(`/crm/stages/${stage.id}`, { name, color })
        : api.post<Stage>('/crm/stages', { name, color, status }),
    onMutate: () => toast.loading(stage ? 'Salvando status…' : 'Adicionando status…'),
    onSuccess: (_saved, _v, id) => {
      invalidateStages(qc);
      toast.success(stage ? 'Status atualizado.' : 'Status adicionado.', { id });
      onClose();
    },
    onError: (e, _v, id) => {
      if (e instanceof ApiError) setError(e.fieldErrors.name);
      toast.error(errorMessage(e), { id });
    },
  });
  const submit = () => {
    if (save.isPending) return;
    if (!name.trim()) {
      setError('Obrigatório');
      return;
    }
    setError(undefined);
    save.mutate();
  };
  return (
    <Modal
      open
      size="narrow"
      dividers={false}
      onClose={onClose}
      title={stage ? 'Editar status' : 'Adicionar status'}
      footer={
        <ModalActions
          onCancel={onClose}
          cancelDisabled={save.isPending}
          confirmLabel="Salvar"
          onConfirm={submit}
          loading={save.isPending}
        />
      }
    >
      <FormStack>
        <Field
          label="Nome"
          required
          htmlFor="stage-name"
          error={error}
          hint="Ex.: Em revisão, Aguardando cliente, Protocolar."
        >
          <TextInput
            id="stage-name"
            value={name}
            maxLength={40}
            invalid={!!error}
            disabled={save.isPending}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                submit();
              }
            }}
          />
        </Field>
        {!stage && (
          <Field
            label="Situação"
            hint="Como as atividades deste status contam na agenda, nos avisos e nos relatórios. Não muda depois."
          >
            <RadioGroup<ActivityStatus>
              ariaLabel="Situação"
              value={status}
              onChange={setStatus}
              disabled={save.isPending}
              options={SITUATIONS}
            />
          </Field>
        )}
        <Field label="Cor">
          <RadioGroup<TagColor>
            ariaLabel="Cor"
            value={color}
            onChange={setColor}
            disabled={save.isPending}
            options={TAG_COLORS.map((option) => ({
              value: option.value,
              label: option.label,
              icon: (
                <span className="inline-flex h-[1lh] items-center">
                  <TagDot color={option.value} />
                </span>
              ),
            }))}
          />
        </Field>
      </FormStack>
    </Modal>
  );
}
