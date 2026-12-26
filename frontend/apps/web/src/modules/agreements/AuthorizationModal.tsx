import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  DateInput,
  Field,
  FormModal,
  FormRow,
  FormStack,
  MoneyInput,
  Select,
  Textarea,
  useToast,
} from '@orvya/ui';
import { formatBRL, fromCents } from '@orvya/shared';
import { api, ApiError, errorMessage } from '@/lib/api';
import { date, todayIso } from '@/lib/format';
import { AGREEMENTS_KEY, monthly, type Authorization, type Terms } from './api';

const MAX_INSTALLMENTS = 24;
const VALIDITY = [1, 3, 7, 15, 30];

export function termsText(terms: Terms[]) {
  if (!terms.length) return 'Sem parcelas informadas';
  const value = formatBRL(fromCents(terms[0].cents));
  return terms.length === 1
    ? `${value} à vista, em ${date(terms[0].dueDate)}`
    : `${terms.length} parcelas de ${value}, a primeira em ${date(terms[0].dueDate)}`;
}

/** Autorização de uma condição fora dos limites: aprova um pedido (com as parcelas pedidas ou outras) ou autoriza direto. */
export function AuthorizationModal({
  matterId,
  request,
  onClose,
}: {
  matterId: string;
  request?: Authorization;
  onClose: () => void;
}) {
  const toast = useToast();
  const qc = useQueryClient();
  const asked = request?.requested ?? [];
  const [count, setCount] = useState(asked.length || 1);
  const [value, setValue] = useState<string | null>(asked.length ? fromCents(asked[0].cents) : null);
  const [first, setFirst] = useState<string | null>(asked[0]?.dueDate ?? null);
  const [validDays, setValidDays] = useState(3);
  const [note, setNote] = useState('');
  const cents = Math.round(Number(value ?? 0) * 100);
  const terms: Terms[] =
    first && /^\d{4}-\d{2}-\d{2}$/.test(first) && cents > 0
      ? Array.from({ length: count }, (_, i) => ({ dueDate: monthly(first, i), cents }))
      : [];
  const save = useMutation({
    mutationFn: () =>
      api.post(
        request
          ? `/agreements/authorizations/${request.id}/decide`
          : `/agreements/matters/${matterId}/authorizations`,
        {
          ...(request ? { approve: true } : {}),
          installments: terms.map((t) => ({ dueDate: t.dueDate, value: fromCents(t.cents) })),
          validDays,
          note: note || null,
        },
      ),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: AGREEMENTS_KEY });
      toast.success('Condição autorizada.');
      onClose();
    },
    onError: (e) =>
      toast.error((e instanceof ApiError && Object.values(e.fieldErrors)[0]) || errorMessage(e)),
  });
  return (
    <FormModal
      open
      onClose={onClose}
      size="medium"
      title={request ? 'Aprovar pedido de acordo' : 'Autorizar condição de acordo'}
      description={
        request
          ? 'Mude as parcelas para aprovar com outra condição. A autorização vale só para as parcelas abaixo.'
          : 'A autorização vale para um acordo neste processo, só com as parcelas abaixo.'
      }
      confirmLabel={request ? 'Aprovar' : 'Autorizar'}
      onConfirm={() => save.mutate()}
      loading={save.isPending}
      disabled={!terms.length}
    >
      <FormStack>
        <FormRow cols={3}>
          <Field label="Parcelas" required htmlFor="agreement-count">
            <Select
              id="agreement-count"
              value={String(count)}
              onChange={(e) => setCount(Number(e.target.value))}
              options={Array.from({ length: MAX_INSTALLMENTS }, (_, i) => ({
                value: String(i + 1),
                label: i === 0 ? 'À vista' : `${i + 1} vezes`,
              }))}
            />
          </Field>
          <Field label={count === 1 ? 'Valor' : 'Valor de cada parcela'} required htmlFor="agreement-value">
            <MoneyInput id="agreement-value" value={value} onChange={setValue} />
          </Field>
          <Field label="Primeiro vencimento" required htmlFor="agreement-first">
            <DateInput id="agreement-first" value={first} onChange={setFirst} min={todayIso()} />
          </Field>
        </FormRow>
        <Field label="A autorização vale por" htmlFor="agreement-validity">
          <Select
            id="agreement-validity"
            value={String(validDays)}
            onChange={(e) => setValidDays(Number(e.target.value))}
            options={VALIDITY.map((d) => ({ value: String(d), label: d === 1 ? '1 dia' : `${d} dias` }))}
          />
        </Field>
        <Field label="Observação para a equipe" htmlFor="agreement-note">
          <Textarea
            id="agreement-note"
            rows={2}
            maxLength={500}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </Field>
        {terms.length > 0 && (
          <p className="m-0 text-sm text-muted-foreground">
            Total de <strong>{formatBRL(fromCents(cents * count))}</strong>
            {count > 1 && `, com a última parcela em ${date(terms[count - 1].dueDate)}`}.
          </p>
        )}
      </FormStack>
    </FormModal>
  );
}
