import { useEffect, useState } from 'react';
import { Autocomplete, Field, FormStack, Modal, type AcOption, ModalActions } from '@orvya/ui';
import { suggest } from '@/lib/lookups';
import { useEditorGuard } from '@/lib/useEditorGuard';
import { useVoidReason } from './parts';

/** Pedido aberto por uma ação em lote: `id` reinicia o formulário a cada abertura; `finish(null)` cancela. */
export interface BulkPrompt<V> {
  id: number;
  count: number;
  finish: (value: V | null) => void;
}

/** Vínculos aplicados a todos os envelopes selecionados; campo ausente mantém o vínculo atual de cada um. */
export type BulkLinkValue = { contactId?: string; matterId?: string };

const envelopes = (n: number) => `${n} ${n === 1 ? 'envelope' : 'envelopes'}`;

/** Um só motivo para anular os envelopes selecionados. */
export function BulkVoidModal({ prompt }: { prompt: BulkPrompt<string> | null }) {
  const voidReason = useVoidReason(prompt?.id);
  const editor = useEditorGuard(voidReason.value, false, !!prompt);
  const cancel = () => editor.close(() => prompt?.finish(null));
  return (
    <Modal
      open={!!prompt}
      onClose={cancel}
      title={`Anular ${envelopes(prompt?.count ?? 0)}`}
      smallTitle
      size="medium"
      footer={
        <ModalActions
          onCancel={cancel}
          confirmLabel="Anular"
          onConfirm={() => {
            const reason = voidReason.confirm();
            if (reason) prompt?.finish(reason);
          }}
          danger
        />
      }
    >
      <FormStack>
        <p className="m-0 text-sm text-muted-foreground">
          Os links de assinatura deixam de funcionar e quem já recebeu o convite é avisado, com o motivo. Não
          dá para desfazer: para enviar de novo, copie o envelope.
        </p>
        {voidReason.fields}
      </FormStack>
    </Modal>
  );
}

/** Contato e/ou processo para todos os envelopes selecionados; o campo em branco mantém o vínculo atual de cada um. */
export function BulkLinkModal({ prompt }: { prompt: BulkPrompt<BulkLinkValue> | null }) {
  const [contact, setContact] = useState<AcOption | null>(null);
  const [matter, setMatter] = useState<AcOption | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    setContact(null);
    setMatter(null);
    setError('');
  }, [prompt?.id]);
  const cancel = () => prompt?.finish(null);
  return (
    <Modal
      open={!!prompt}
      onClose={cancel}
      title={`Vincular ${envelopes(prompt?.count ?? 0)} no Orvya`}
      smallTitle
      size="medium"
      footer={
        <ModalActions
          onCancel={cancel}
          confirmLabel="Salvar vínculos"
          onConfirm={() => {
            if (!contact && !matter) return setError('Escolha um contato ou um processo.');
            prompt?.finish({
              ...(contact ? { contactId: contact.id } : {}),
              ...(matter ? { matterId: matter.id } : {}),
            });
          }}
        />
      }
    >
      <FormStack>
        <p className="m-0 text-sm text-muted-foreground">
          O campo em branco mantém o vínculo atual de cada envelope.
        </p>
        <Field label="Contato" error={error || undefined}>
          <Autocomplete
            aria-label="Contato"
            value={contact}
            onChange={(v) => {
              setContact(v);
              setError('');
            }}
            load={suggest('contact')}
            placeholder="Buscar contato"
          />
        </Field>
        <Field label="Processo ou caso">
          <Autocomplete
            aria-label="Processo ou caso"
            value={matter}
            onChange={(v) => {
              setMatter(v);
              setError('');
            }}
            load={suggest('matter')}
            placeholder="Buscar processo"
          />
        </Field>
      </FormStack>
    </Modal>
  );
}
