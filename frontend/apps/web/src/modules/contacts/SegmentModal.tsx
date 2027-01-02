import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Field, FormStack, Modal, ModalActions, RadioGroup, TextInput, useToast } from '@orvya/ui';
import { api, ApiError, errorMessage } from '@/lib/api';
import { usePerms } from '@/lib/auth';
import { savedSegmentsKey, type SavedSegment } from './segments';

/** Salva os filtros da lista com um nome ou muda o nome de um segmento. Só quem administra mostra um segmento ao escritório todo. */
export function SegmentModal({
  segment,
  params,
  onSaved,
  onClose,
}: {
  /** O segmento a renomear; sem ele, cria um com `params`. */
  segment?: SavedSegment;
  params: Record<string, string>;
  onSaved: (saved: SavedSegment) => void;
  onClose: () => void;
}) {
  const toast = useToast();
  const qc = useQueryClient();
  const perms = usePerms();
  const [name, setName] = useState(segment?.name ?? '');
  const [office, setOffice] = useState(segment?.visibility === 'OFFICE');
  const [error, setError] = useState<string>();
  // O segmento de uma equipe segue com ela: aqui só muda o nome.
  const canShare = perms.can('admin.access') && segment?.visibility !== 'TEAM';
  const save = useMutation({
    mutationFn: () => {
      const body = { name: name.trim(), ...(canShare ? { visibility: office ? 'OFFICE' : 'PERSONAL' } : {}) };
      return segment
        ? api.put<SavedSegment>(`/saved-views/${segment.id}`, body)
        : api.post<SavedSegment>('/saved-views', { ...body, module: 'CONTACTS', config: { params } });
    },
    onMutate: () => toast.loading('Salvando segmento…'),
    onSuccess: (saved, _v, id) => {
      toast.success('Segmento salvo.', { id });
      void qc.invalidateQueries({ queryKey: savedSegmentsKey });
      onSaved(saved);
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
      title={segment ? 'Renomear segmento' : 'Salvar segmento'}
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
        <Field label="Nome" required htmlFor="segment-name" error={error}>
          <TextInput
            id="segment-name"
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
        {canShare && (
          <Field label="Quem vê">
            <RadioGroup<'PERSONAL' | 'OFFICE'>
              ariaLabel="Quem vê"
              value={office ? 'OFFICE' : 'PERSONAL'}
              onChange={(value) => setOffice(value === 'OFFICE')}
              disabled={save.isPending}
              options={[
                { value: 'PERSONAL', label: 'Só eu' },
                { value: 'OFFICE', label: 'Todo o escritório' },
              ]}
            />
          </Field>
        )}
      </FormStack>
    </Modal>
  );
}
