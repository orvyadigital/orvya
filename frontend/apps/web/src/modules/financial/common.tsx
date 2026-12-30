import { useEditorGuard } from '@/lib/useEditorGuard';
import { useSingleFlight } from '@/lib/useSingleFlight';
import { useState } from 'react';
import { Banner, DateInput, Field, Modal, PeriodNav, RadioGroup, Select, ModalActions } from '@orvya/ui';
import { todayIso } from '@/lib/format';
import { useAccounts, type Entry } from './api';
import { EntryAttachments } from './EntryAttachments';
import { useEntry } from './useEntry';

const MONTHS = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
];

export const monthLabel = (ym: string) => `${MONTHS[Number(ym.slice(5, 7)) - 1]} de ${ym.slice(0, 4)}`;
export const shiftMonth = (ym: string, n: number) => {
  const total = Number(ym.slice(0, 4)) * 12 + Number(ym.slice(5, 7)) - 1 + n;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, '0')}`;
};
export const monthBounds = (ym: string) => {
  const [y, m] = ym.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from: `${ym}-01`, to: `${ym}-${String(last).padStart(2, '0')}` };
};

/** Mês da lista ("aaaa-mm") no navegador de período do design system. */
export function MonthNav({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <PeriodNav
      label={monthLabel(value)}
      previousLabel="Mês anterior"
      nextLabel="Próximo mês"
      onPrevious={() => onChange(shiftMonth(value, -1))}
      onNext={() => onChange(shiftMonth(value, 1))}
    />
  );
}

/** Cobrança em aberto emitida por um provedor que a conta não usa mais: o Orvya não a cancela nem reconhece o pagamento. */
export function DetachedChargeNotice() {
  return (
    <Banner tone="warning">
      A conta deste lançamento não usa mais o provedor que emitiu a cobrança. O cliente ainda pode pagar o
      boleto ou Pix antigo: cancele-o no site do provedor antes de dar a baixa, alterar o valor ou excluir.
    </Banner>
  );
}

export const futureHint = (date: string | null) =>
  date && date > todayIso()
    ? 'Esta data está no futuro, mas o valor já entra no saldo de hoje. Confira o dia e o ano.'
    : undefined;

export const BILLED_ENTRY_MESSAGE = 'Este lançamento foi gerado por uma fatura. Cancele a fatura em Faturas.';

/** Confirmações do lançamento, iguais na lista e na visualização. */
export const deleteEntryConfirm = (e: Entry) => ({
  title: e.isTransfer ? 'Deseja excluir esta transferência?' : 'Deseja excluir este lançamento?',
  message: e.isTransfer
    ? 'Os dois lançamentos da transferência (saída e entrada) serão excluídos.'
    : e.description,
  danger: true,
  confirmLabel: 'Excluir',
});
export const UNSETTLE_CONFIRM = {
  title: 'Desfazer baixa deste lançamento?',
  message:
    'O lançamento voltará a ficar em aberto. O saldo da conta será recalculado; esta ação não estorna um pagamento no provedor.',
  confirmLabel: 'Desfazer baixa',
};

export interface SettleValue {
  date: string;
  accountId: string | null;
}

/** Diálogo de baixa (data + conta). */
export function SettleDialog({
  title,
  defaultAccountId,
  entryId,
  onConfirm,
  onClose,
  loading,
  confirmLabel = 'Confirmar',
}: {
  title: string;
  defaultAccountId?: string | null;
  entryId?: string;
  onConfirm: (v: SettleValue) => void | Promise<unknown>;
  onClose: () => void;
  loading?: boolean;
  confirmLabel?: string;
}) {
  const accounts = useAccounts();
  const run = useSingleFlight();
  const [date, setDate] = useState<string | null>(todayIso());
  const [accountId, setAccountId] = useState(defaultAccountId ?? '');
  const [uploading, setUploading] = useState(false);
  const entry = useEntry(entryId);
  const pending = !!loading || uploading;
  const editor = useEditorGuard({ date, accountId }, pending);
  const requestClose = () => editor.close(onClose);
  const confirm = async () => {
    if (!date || pending) return;
    await onConfirm({ date, accountId: accountId || null });
  };
  return (
    <Modal
      open
      onClose={requestClose}
      title={title}
      size="narrow"
      footer={
        <ModalActions
          onCancel={requestClose}
          cancelDisabled={pending}
          confirmLabel={confirmLabel}
          onConfirm={() => void run(confirm).catch(() => undefined)}
          loading={pending}
          disabled={!date}
        />
      }
    >
      <fieldset disabled={pending} className="stack-sm m-0 min-w-0 border-0 p-0">
        {entry.data?.chargeDetached && <DetachedChargeNotice />}
        <Field label="Data" required error={date ? undefined : 'Obrigatório'} hint={futureHint(date)}>
          <DateInput value={date} onChange={setDate} aria-label="Data" />
        </Field>
        <Field label="Conta" htmlFor="settle-acc">
          <Select
            id="settle-acc"
            value={accountId}
            onChange={(e) => setAccountId(e.target.value)}
            placeholder="Manter a conta do lançamento"
            options={(accounts.data ?? [])
              .filter((a) => a.isActive)
              .map((a) => ({ value: a.id, label: a.name }))}
          />
        </Field>
        {entryId && (
          <Field label="Anexos do lançamento">
            <EntryAttachments entryId={entryId} disabled={!!loading} onPendingChange={setUploading} />
          </Field>
        )}
      </fieldset>
    </Modal>
  );
}

/** Baixa em lote: `ask` abre o diálogo e devolve a data e a conta escolhidas (nulo ao desistir). */
export function useBulkSettle(title: string) {
  const [asking, setAsking] = useState<{ finish: (value: SettleValue | null) => void } | null>(null);
  const ask = () => new Promise<SettleValue | null>((finish) => setAsking({ finish }));
  const finish = (value: SettleValue | null) => {
    asking?.finish(value);
    setAsking(null);
  };
  const dialog = asking && <SettleDialog title={title} onClose={() => finish(null)} onConfirm={finish} />;
  return { ask, dialog };
}

/** Exclusão de lançamento recorrente: somente este ou este e os seguintes. */
export function DeleteScopeDialog({
  onConfirm,
  onClose,
  loading,
}: {
  onConfirm: (scope: 'this' | 'following') => void;
  onClose: () => void;
  loading?: boolean;
}) {
  const [scope, setScope] = useState<'this' | 'following'>('this');
  return (
    <Modal
      open
      onClose={onClose}
      title="Excluir lançamento recorrente"
      size="narrow"
      accent="var(--destructive)"
      footer={
        <ModalActions
          onCancel={onClose}
          confirmLabel="Excluir"
          onConfirm={() => onConfirm(scope)}
          loading={loading}
          danger
        />
      }
    >
      <p style={{ marginTop: 0 }}>Este lançamento faz parte de uma série mensal. O que deseja excluir?</p>
      <RadioGroup
        vertical
        value={scope}
        onChange={setScope}
        options={[
          { value: 'this', label: 'Somente este lançamento' },
          { value: 'following', label: 'Este e os próximos em aberto (encerra a série)' },
        ]}
      />
    </Modal>
  );
}
