import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Autocomplete,
  Field,
  FormStack,
  Modal,
  ModalActions,
  Select,
  TextInput,
  useToast,
  type AcOption,
} from '@orvya/ui';
import { api, ApiError, errorMessage } from '@/lib/api';
import { suggest } from '@/lib/lookups';
import { useMessageContext } from '@/modules/messages/api';
import { keys, type ConnectionLite, type ConversationDetail } from './api';

export const startConversation = (body: { connectionId: string; phone: string; contactId?: string | null }) =>
  api.post<ConversationDetail>('/whatsapp/conversations', body);

/** Número que está enviando: conectado, dentro do limite do plano e pronto. */
export const canSend = (c: ConnectionLite) => c.status === 'ACTIVE' && !c.suspended && !c.needsPin;

/** Número que pode iniciar conversa. O de QR Code só responde: escrever primeiro é o que mais leva a banimento. */
export const canStart = (c: ConnectionLite) => canSend(c) && c.mode !== 'QR';

/** O escritório escreve primeiro: escolhe o contato ou digita um telefone. */
export function NewConversationModal({
  connections,
  onClose,
  onOpen,
}: {
  connections: ConnectionLite[];
  onClose: () => void;
  onOpen: (id: string) => void;
}) {
  const qc = useQueryClient();
  const toast = useToast();
  const usable = connections.filter(canStart);
  const [connectionId, setConnectionId] = useState(usable[0]?.id ?? '');
  const [contact, setContact] = useState<AcOption | null>(null);
  const [typed, setTyped] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const context = useMessageContext(contact?.id ?? null);
  const phones = context.data?.phones ?? [];
  const phone = typed ?? phones.find((p) => p.type === 'WHATSAPP')?.number ?? phones[0]?.number ?? '';
  const start = useMutation({
    mutationFn: () => startConversation({ connectionId, phone: phone.trim(), contactId: contact?.id }),
    onSuccess: (c) => {
      qc.setQueryData(keys.detail(c.id), c);
      void qc.invalidateQueries({ queryKey: keys.lists });
      onOpen(c.id);
    },
    onError: (e) => {
      if (e instanceof ApiError) setErrors(e.fieldErrors);
      toast.error(errorMessage(e));
    },
  });
  return (
    <Modal
      open
      size="narrow"
      onClose={onClose}
      title="Nova conversa"
      footer={
        <ModalActions
          onCancel={onClose}
          cancelDisabled={start.isPending}
          confirmLabel="Abrir conversa"
          loading={start.isPending}
          disabled={!connectionId}
          onConfirm={() =>
            phone.replace(/\D/g, '').length >= 10
              ? start.mutate()
              : setErrors({ phone: 'Informe o celular com DDD.' })
          }
        />
      }
    >
      <FormStack>
        {usable.length > 1 && (
          <Field label="Pelo número" required htmlFor="nc-number">
            <Select
              id="nc-number"
              value={connectionId}
              onChange={(e) => setConnectionId(e.target.value)}
              options={usable.map((c) => ({
                value: c.id,
                label: [c.name, c.displayPhone].filter(Boolean).join(' · '),
              }))}
            />
          </Field>
        )}
        <Field label="Contato" htmlFor="nc-contact">
          <Autocomplete
            id="nc-contact"
            value={contact}
            onChange={(v) => {
              setContact(v);
              setTyped(null);
            }}
            load={suggest('contact')}
            placeholder="Digite para procurar"
          />
        </Field>
        <Field label="Celular" required htmlFor="nc-phone" error={errors.phone}>
          <TextInput
            id="nc-phone"
            type="tel"
            value={phone}
            maxLength={40}
            placeholder="(11) 90000-0000"
            invalid={!!errors.phone}
            onChange={(e) => {
              setTyped(e.target.value);
              setErrors({});
            }}
          />
        </Field>
      </FormStack>
    </Modal>
  );
}
