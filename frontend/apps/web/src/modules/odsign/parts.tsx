import { useEffect, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import {
  Autocomplete,
  Badge,
  Banner,
  Field,
  FormStack,
  Icon,
  Modal,
  RadioGroup,
  Textarea,
  useToast,
  type AcOption,
  type BadgeTone,
  ModalActions,
} from '@orvya/ui';
import { api, errorMessage } from '@/lib/api';
import { changedFields } from '@/lib/forms';
import { suggest } from '@/lib/lookups';
import { useEditorGuard } from '@/lib/useEditorGuard';
import { date, time } from '@/lib/format';
import {
  unconfirmedVoid,
  type EnvelopeDeleteResult,
  type EnvelopeDetail,
  type EnvelopeItem,
  type EnvelopeRecipient,
  type EnvelopeStatus,
} from './api';
import { STATUS_LABEL, STATUS_TONE, VOID_REASONS } from './labels';

export const inProgress = (status: EnvelopeStatus) => status === 'sent' || status === 'delivered';

/**
 * Em curso ou a corrigir: dá para anular e, para sair do Orvya, precisa ser anulado antes (como o Eliminar do app do
 * ODSign, que vale para rascunho, concluído, recusado, anulado e expirado).
 */
export const voidable = (status: EnvelopeStatus) => inProgress(status) || status === 'correct';

/**
 * Texto de quem está na vez. `me` é o próprio remetente na conta ODSign (o "É necessário assinar" do app de lá): no Orvya,
 * quem vê a lista nem sempre é essa pessoa, então aparece o nome dela, como nos demais.
 */
export function waitingText(e: Pick<EnvelopeItem, 'waitingFor' | 'senderName'>) {
  if (e.waitingFor === 'me') return e.senderName ? `Aguardando ${e.senderName}` : 'Aguardando o remetente';
  return e.waitingFor ? `Aguardando ${e.waitingFor}` : 'Aguardando os destinatários';
}

/**
 * Estado do envelope: em curso, "Pendente" (com o progresso no nome acessível) e quem está na vez; nos demais, o estado,
 * com a bolinha no tom dele.
 */
export function StatusCell({
  e,
}: {
  e: Pick<EnvelopeItem, 'status' | 'statusLabel' | 'progress' | 'waitingFor' | 'senderName'>;
}) {
  if (inProgress(e.status)) {
    return (
      <div className="flex min-w-40 max-w-80 flex-col items-start gap-1.5">
        <Badge status tone="warning" aria-label={`Pendente, ${e.progress}% assinado`}>
          Pendente
        </Badge>
        <span>{waitingText(e)}</span>
      </div>
    );
  }
  const label = e.statusLabel || STATUS_LABEL[e.status] || e.status;
  return (
    <Badge status tone={STATUS_TONE[e.status] ?? 'neutral'}>
      {label}
    </Badge>
  );
}

/** Data e hora como nos selos do app do ODSign: 11/11/2026 | 15:10. */
export const stamp = (iso: string | null) => (iso ? `${date(iso)} | ${time(iso)}` : '');

/** Situação de cada destinatário, com a data, como a aba Destinatários do app do ODSign. */
export function recipientStatus(r: EnvelopeRecipient): { text: string; tone: BadgeTone } {
  switch (r.status) {
    case 'signed':
      return {
        text: `${r.type === 'viewer' ? 'Visualizado' : 'Assinado'} em ${stamp(r.signedAt)}`,
        tone: 'success',
      };
    case 'completed':
      return { text: `Cópia entregue${r.signedAt ? ` em ${stamp(r.signedAt)}` : ''}`, tone: 'success' };
    case 'declined':
      return { text: `Recusou em ${stamp(r.declinedAt)}`, tone: 'danger' };
    case 'delivered':
      return { text: `Visualizou em ${stamp(r.deliveredAt)}`, tone: 'info' };
    case 'sent':
      return { text: r.sentAt ? `Enviado em ${stamp(r.sentAt)}` : 'Enviado', tone: 'neutral' };
    default:
      return { text: r.statusLabel ?? 'Aguardando a vez', tone: 'neutral' };
  }
}

/** Data e hora em duas linhas, como a coluna Última alteração do app do ODSign. */
export function DateTimeCell({ value }: { value: string | null }) {
  if (!value) return <span className="text-muted-foreground">—</span>;
  return (
    <span className="flex flex-col tabular-nums">
      <span>{date(value)}</span>
      <span className="text-muted-foreground">{time(value)}</span>
    </span>
  );
}

/**
 * Motivo da anulação, de um envelope ou do lote: os do app do ODSign ou outro, até 200 caracteres. Os campos reiniciam
 * quando `resetKey` muda; `confirm` devolve o motivo ou aponta o que falta e devolve nulo. `value` é o que foi preenchido,
 * para a janela perguntar antes de descartar.
 */
export function useVoidReason(resetKey: string | number | undefined) {
  const [choice, setChoice] = useState<string>(VOID_REASONS[0]);
  const [other, setOther] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    setChoice(VOID_REASONS[0]);
    setOther('');
    setError('');
  }, [resetKey]);
  const confirm = () => {
    const reason = choice === 'other' ? other.trim() : choice;
    if (reason && reason.length <= 200) return reason;
    setError(reason ? 'Use até 200 caracteres.' : 'Descreva o motivo da anulação.');
    return null;
  };
  const fields = (
    <>
      <Field label="Motivo da anulação" required error={choice !== 'other' ? undefined : error}>
        <RadioGroup
          name="void-reason"
          vertical
          value={choice}
          onChange={(v) => {
            setChoice(v);
            setError('');
          }}
          options={[
            ...VOID_REASONS.map((r) => ({ value: r, label: r })),
            { value: 'other', label: 'Outro motivo' },
          ]}
        />
      </Field>
      {choice === 'other' && (
        <Field label="Descreva o motivo" required error={error} counter={{ value: other.length, max: 200 }}>
          <Textarea
            value={other}
            maxLength={200}
            rows={3}
            onChange={(e) => {
              setOther(e.target.value);
              setError('');
            }}
          />
        </Field>
      )}
    </>
  );
  return { confirm, fields, value: { choice, other } };
}

/**
 * Anulação de um envelope. Não dá para desfazer. Com `remove` ("Anular e excluir"), o envelope em curso é anulado no
 * ODSign e, em seguida, sai do Orvya para os Excluídos. Quem usa atualiza as listas em `onVoided` e `onDeleted`.
 */
export function VoidModal({
  envelope,
  remove = false,
  onClose,
  onVoided,
  onDeleted,
}: {
  envelope: Pick<EnvelopeItem, 'id' | 'subject'> | null;
  remove?: boolean;
  onClose: () => void;
  onVoided?: (e: EnvelopeDetail) => void;
  onDeleted?: () => void;
}) {
  const toast = useToast();
  const voidReason = useVoidReason(envelope?.id);
  const mutation = useMutation({
    mutationFn: async (
      reason: string,
    ): Promise<{ detail?: EnvelopeDetail; removed?: EnvelopeDeleteResult }> => {
      if (!remove)
        return {
          detail: await api
            .post<EnvelopeDetail>(`/odsign/envelopes/${envelope!.id}/void`, { reason })
            .catch(unconfirmedVoid),
        };
      return {
        removed: await api
          .del<EnvelopeDeleteResult>(`/odsign/envelopes/${envelope!.id}`, { reason })
          .catch(unconfirmedVoid),
      };
    },
    onSuccess: ({ detail, removed }) => {
      // Antes do resto: quem usa pode sair da página em `onDeleted`.
      editor.commit();
      if (removed) {
        // Sem "Desfazer": a anulação não volta atrás; o envelope anulado pode voltar para a lista pelos Excluídos.
        toast.success(
          removed.voided ? 'Envelope anulado e excluído do Orvya.' : 'Envelope excluído do Orvya.',
          {
            description:
              removed.notice ??
              'Os destinatários já avisados recebem a notificação com o motivo. O envelope fica nos Excluídos.',
          },
        );
        onDeleted?.();
      } else {
        toast.success('Envelope anulado. Os destinatários já avisados recebem a notificação com o motivo.');
        if (detail) onVoided?.(detail);
      }
      onClose();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const editor = useEditorGuard(voidReason.value, mutation.isPending, !!envelope);
  const requestClose = () => editor.close(onClose);
  return (
    <Modal
      open={!!envelope}
      onClose={requestClose}
      title={remove ? 'Anular e excluir envelope' : 'Anular envelope'}
      smallTitle
      size="medium"
      footer={
        <ModalActions
          onCancel={requestClose}
          confirmLabel={remove ? 'Anular e excluir' : 'Anular'}
          onConfirm={() => {
            const reason = voidReason.confirm();
            if (reason) mutation.mutate(reason);
          }}
          loading={mutation.isPending}
          danger
        />
      }
    >
      <FormStack>
        {remove ? (
          <p className="m-0 text-sm text-muted-foreground">
            “{envelope?.subject}” está em curso: para sair do Orvya, ele é anulado antes no ODSign. Os links
            de assinatura deixam de funcionar e quem já recebeu o convite é avisado, com o motivo. A anulação
            não pode ser desfeita; o envelope vai para os Excluídos.
          </p>
        ) : (
          <p className="m-0 text-sm text-muted-foreground">
            “{envelope?.subject}” passa a Anulado e todos os links de assinatura deixam de funcionar. A
            anulação não pode ser desfeita: para enviar de novo, copie o envelope.
          </p>
        )}
        {voidReason.fields}
      </FormStack>
    </Modal>
  );
}

/**
 * Vínculos do envelope no Orvya: contato, processo e o arquivamento automático do PDF assinado. Quem usa atualiza as
 * listas em `onSaved`.
 */
export function LinkModal({
  envelope,
  onClose,
  onSaved,
}: {
  envelope: EnvelopeDetail | null;
  onClose: () => void;
  onSaved?: (e: EnvelopeDetail) => void;
}) {
  const toast = useToast();
  const [contact, setContact] = useState<AcOption | null>(null);
  const [matter, setMatter] = useState<AcOption | null>(null);
  useEffect(() => {
    if (!envelope) return;
    setContact(envelope.contact ? { id: envelope.contact.id, label: envelope.contact.name } : null);
    setMatter(envelope.matter ? { id: envelope.matter.id, label: envelope.matter.title } : null);
  }, [envelope]);
  const mutation = useMutation({
    mutationFn: () =>
      api.patch<EnvelopeDetail>(
        `/odsign/envelopes/${envelope!.id}`,
        // Só o vínculo trocado aqui: o outro pode ter mudado com a janela aberta, ou ser um processo que a pessoa não vê.
        changedFields(
          { contactId: contact?.id ?? null, matterId: matter?.id ?? null },
          { contactId: envelope!.contact?.id, matterId: envelope!.matter?.id },
        ),
      ),
    onSuccess: (data) => {
      toast.success('Vínculos do envelope atualizados.');
      onSaved?.(data);
      onClose();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <Modal
      open={!!envelope}
      onClose={onClose}
      title="Vincular no Orvya"
      smallTitle
      size="medium"
      footer={
        <ModalActions
          onCancel={onClose}
          confirmLabel="Salvar vínculos"
          onConfirm={() => mutation.mutate()}
          loading={mutation.isPending}
        />
      }
    >
      <FormStack>
        <Field label="Contato">
          <Autocomplete
            aria-label="Contato"
            value={contact}
            onChange={setContact}
            load={suggest('contact')}
            placeholder="Buscar contato"
          />
        </Field>
        <Field
          label="Processo ou caso"
          hint={
            envelope?.matterRestricted
              ? 'O envelope está vinculado a um processo que você não pode ver; ele continua vinculado.'
              : undefined
          }
        >
          <Autocomplete
            aria-label="Processo ou caso"
            value={matter}
            onChange={setMatter}
            load={suggest('matter')}
            placeholder="Buscar processo"
          />
        </Field>
        {envelope?.signedDocument && (
          <Banner tone="success" title="Documento assinado já guardado">
            {envelope.signedDocument.description}
          </Banner>
        )}
      </FormStack>
    </Modal>
  );
}

/**
 * Link para uma página do ODSign numa nova aba. Só para o que dispensa a conta de lá (a verificação da autenticidade) ou
 * para quem administra a conta (o plano): nem todos que usam o Orvya entram no app do ODSign, então os envelopes não
 * levam para ele.
 */
export function OdsignAppLink({ url, children }: { url: string; children: string }) {
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-1 text-primary-text hover:underline"
    >
      {children}
      <Icon name="external-link" size="xs" aria-hidden />
    </a>
  );
}
