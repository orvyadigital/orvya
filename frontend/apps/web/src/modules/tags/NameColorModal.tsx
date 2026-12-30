import { useState, type ReactNode } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Field, FormStack, Modal, ModalActions, RadioGroup, TextInput, useToast } from '@orvya/ui';
import { ApiError, errorMessage } from '@/lib/api';
import { TAG_COLORS, type TagColor } from './api';
import { TagDot } from './TagChips';

interface NameColor {
  name: string;
  color: TagColor;
}

/** Cadastro e edição do que tem nome curto e cor da paleta: a etiqueta e o status do CRM. */
export function NameColorModal({
  initial,
  title,
  inputId,
  hint,
  savingText,
  savedText,
  save: request,
  onSaved,
  onClose,
  extra,
}: {
  initial?: NameColor;
  title: string;
  inputId: string;
  hint: string;
  savingText: string;
  savedText: string;
  save: (values: NameColor) => Promise<unknown>;
  /** Atualiza as telas que mostram o item. */
  onSaved: () => void;
  onClose: () => void;
  /** Campo entre o nome e a cor. */
  extra?: (disabled: boolean) => ReactNode;
}) {
  const toast = useToast();
  const [name, setName] = useState(initial?.name ?? '');
  const [color, setColor] = useState<TagColor>(initial?.color ?? 'blue');
  const [error, setError] = useState<string>();
  const save = useMutation({
    mutationFn: () => request({ name, color }),
    onMutate: () => toast.loading(savingText),
    onSuccess: (_saved, _v, id) => {
      onSaved();
      toast.success(savedText, { id });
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
      title={title}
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
        <Field label="Nome" required htmlFor={inputId} error={error} hint={hint}>
          <TextInput
            id={inputId}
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
        {extra?.(save.isPending)}
        <Field label="Cor">
          <RadioGroup<TagColor>
            ariaLabel="Cor"
            value={color}
            onChange={setColor}
            disabled={save.isPending}
            options={TAG_COLORS.map((option) => ({
              value: option.value,
              label: option.label,
              // Na altura da linha do texto, para a bolinha ficar centrada no nome da cor.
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
