import { useState } from 'react';
import { Field, Modal, ModalActions, TextInput } from '@orvya/ui';
import { GROUP_NAME_MAX } from './navLayout';

/** Nome de um grupo do menu: ao criar e ao renomear. */
export default function GroupNameModal({
  title,
  initial = '',
  confirmLabel,
  onSave,
  onClose,
}: {
  title: string;
  initial?: string;
  confirmLabel: string;
  onSave: (name: string) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState(initial);
  const value = name.trim();
  return (
    <Modal
      open
      onClose={onClose}
      size="narrow"
      title={title}
      footer={
        <ModalActions onCancel={onClose} confirmLabel={confirmLabel} form="nav-group" disabled={!value} />
      }
    >
      <form
        id="nav-group"
        onSubmit={(event) => {
          event.preventDefault();
          if (!value) return;
          onSave(value);
          onClose();
        }}
      >
        <Field label="Nome do grupo" required>
          <TextInput
            autoFocus
            value={name}
            maxLength={GROUP_NAME_MAX}
            onChange={(event) => setName(event.target.value)}
          />
        </Field>
      </form>
    </Modal>
  );
}
