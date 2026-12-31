import { useId, useState } from 'react';
import { Field, Modal, ModalActions, PasswordInput } from '@orvya/ui';
import { ApiError } from '@/lib/api';

/** Motivo que a API deu para recusar a senha atual, se foi ela o problema. */
export const passwordError = (e: unknown) =>
  e instanceof ApiError ? e.details?.fieldErrors?.find((f) => f.path === 'password')?.message : undefined;

/** Senha atual para conectar ou desconectar a conta Google ou Microsoft e o ID Apple; `loadError` avisa antes do campo. */
export function PasswordConfirmModal({
  id,
  title,
  text,
  loadError,
  confirmLabel,
  loading,
  danger,
  error,
  setError,
  onSubmit,
  onClose,
}: {
  id: string;
  title: string;
  text: string;
  loadError?: string;
  confirmLabel: string;
  loading: boolean;
  danger?: boolean;
  /** Erro no campo da senha. */
  error: string | null;
  setError: (message: string | null) => void;
  onSubmit: (password: string) => void;
  onClose: () => void;
}) {
  const [password, setPassword] = useState('');
  const formId = useId();
  return (
    <Modal
      open
      onClose={onClose}
      title={title}
      footer={
        <ModalActions
          onCancel={onClose}
          confirmLabel={confirmLabel}
          form={formId}
          loading={loading}
          danger={danger}
        />
      }
    >
      <form
        id={formId}
        className="stack-sm"
        onSubmit={(e) => {
          e.preventDefault();
          setError(password ? null : 'Informe sua senha atual.');
          if (password) onSubmit(password);
        }}
      >
        <p style={{ margin: 0 }}>{text}</p>
        {loadError && (
          <p className="text-sm text-destructive" style={{ margin: 0 }}>
            {loadError}
          </p>
        )}
        <Field label="Senha atual" required htmlFor={id} error={error}>
          <PasswordInput
            id={id}
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            invalid={!!error}
          />
        </Field>
      </form>
    </Modal>
  );
}
