import { CancelSubscriptionModal } from '../../billing/CancelSubscriptionModal';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { officePath } from '../../paths';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Icon,
  copyText,
  Field,
  FilterButton,
  FilterChecklist,
  FormModal,
  Pagination,
  RadioGroup,
  SearchBox,
  Select,
  Sub,
  Table,
  Toolbar,
  useToast,
  COLUMN_WIDTH,
  type FilterGroup,
} from '@orvya/ui';
import { planBillingType, SUBSCRIPTION_STATUS_LABEL } from '@orvya/shared';
import { api, errorMessage } from '@/lib/api';
import { periodAhead } from '@/modules/plan/shared';
import { date, money } from '@/lib/format';
import {
  adminListing,
  apiQuery,
  CsvButton,
  StatusBadge,
  TenantLink,
  useQueryFilters,
  useSaPerms,
  type AdminPage,
} from '../../ui';
import { ChangePlanModal } from '../../billing/ChangePlanModal';
import { ReactivationQuote, useReactivationQuote } from '../../billing/ReactivationQuote';
import { BILLING_TYPE_OPTIONS, billingTypeLabel } from '../../billing/shared';
import { usePlanOptions } from '../../components/tenant';
import { CYCLE_OPTIONS, cycleLabel, scheduledChange } from '../../format';
import { FilterSectionLayout } from '../../kit';

// Assinaturas — doc 05 §4.6 + doc 06 §A.9.1.

interface SubRow {
  id: string;
  tenant: { id: string; name: string };
  plan: { code: string; name: string };
  cycle: 'MONTHLY' | 'YEARLY';
  value: string | null;
  monthlyValue: string | null;
  customPrice: string | null;
  isComplimentary: boolean;
  status: string;
  billingType: string | null;
  currentPeriodStart: string | null;
  currentPeriodEnd: string | null;
  pendingPlan: { code: string; name: string } | null;
  pendingCycle: string | null;
  pendingChangeAt: string | null;
  cancelAt: string | null;
  asaasSubscriptionId: string | null;
}

const DEFAULTS = {
  status: '',
  plan: '',
  cycle: '',
  billingType: '',
  scheduled: '',
  complimentary: '',
  q: '',
};
/** A situação fica no menu lateral, não nos filtros: "Limpar filtros" a mantém. */
const KEEP = ['status'];
const STATUS_GROUP: FilterGroup = {
  key: 'status',
  title: 'Situação',
  allLabel: 'Todas as situações',
  options: Object.entries(SUBSCRIPTION_STATUS_LABEL).map(([value, label]) => ({ value, label })),
};
type Act = 'plan' | 'billingType' | 'cancel' | 'reactivate' | 'sync' | 'unschedule' | 'abandon';
/** Marcações do filtro "Mostrar só" ("1" quando marcadas). */
const FIELD_KEYS = ['scheduled', 'complimentary'] as const;
const FLAG_LABEL: Record<(typeof FIELD_KEYS)[number], string> = {
  scheduled: 'Com mudança agendada',
  complimentary: 'Cortesia',
};

/** Assinaturas comerciais dos escritórios, separadas por situação no menu lateral: plano, ciclo, valor e mudanças agendadas. */
export function SubscriptionsTab() {
  const f = useQueryFilters(DEFAULTS, KEEP);
  const perms = useSaPerms();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const query = apiQuery(f.values);
  const q = useQuery({
    queryKey: ['sa', 'subscriptions', query],
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      api.get<AdminPage<SubRow>>('/superadmin/subscriptions', query, { signal }),
    placeholderData: keepPreviousData,
  });
  const plans = usePlanOptions();
  const toast = useToast();
  const [act, setAct] = useState<{ s: SubRow; a: Act } | null>(null);
  const refresh = () => qc.invalidateQueries({ queryKey: ['sa', 'subscriptions'] });
  const listing = adminListing(q, f, { title: 'Nenhuma assinatura encontrada' });
  const flags = FIELD_KEYS.filter((key) => f.values[key] === '1');
  const setFlags = (next: string[]) =>
    f.set(Object.fromEntries(FIELD_KEYS.map((key) => [key, next.includes(key) ? '1' : null])));
  const groups: FilterGroup[] = [
    {
      key: 'plan',
      title: 'Plano',
      allLabel: plans.isError ? 'Todos (não foi possível carregar os planos)' : 'Todos os planos',
      options: plans.options.map((p) => ({ value: p.value, label: p.label })),
    },
    { key: 'cycle', title: 'Ciclo', allLabel: 'Todos os ciclos', options: CYCLE_OPTIONS },
    {
      key: 'billingType',
      title: 'Forma de pagamento',
      allLabel: 'Todas as formas',
      options: BILLING_TYPE_OPTIONS,
    },
  ];

  return (
    <>
      <FilterSectionLayout
        group={STATUS_GROUP}
        value={f.values.status}
        onChange={(status) => f.set({ status })}
      >
        <Toolbar>
          <FilterButton
            title="Filtros das assinaturas"
            groups={groups}
            value={f.values}
            onApply={(next) => f.set(next)}
            fields={[
              {
                key: 'flags',
                title: 'Mostrar só',
                value: flags.map((key) => FLAG_LABEL[key]).join(', '),
                onClear: () => setFlags([]),
                children: (
                  <FilterChecklist
                    label="Mostrar só"
                    options={FIELD_KEYS.map((key) => ({ value: key, label: FLAG_LABEL[key] }))}
                    value={flags}
                    onChange={setFlags}
                  />
                ),
              },
            ]}
            onClear={f.clear}
          />
          <SearchBox
            inputLabel="Buscar assinaturas"
            value={f.values.q}
            onCommit={(value) => f.set({ q: value })}
          />
          <div className="ml-auto">
            <CsvButton path="/superadmin/subscriptions/export.csv" query={query} name="assinaturas" />
          </div>
        </Toolbar>
        <Table<SubRow>
          caption="Assinaturas"
          {...listing.table}
          rowKey={(r) => r.id}
          columns={[
            {
              key: 'tenant',
              header: 'Escritório',
              render: (r) => (
                <span className="font-medium">
                  <TenantLink tenant={r.tenant} />
                </span>
              ),
            },
            { key: 'plan', header: 'Plano', width: COLUMN_WIDTH.short, render: (r) => r.plan.name },
            { key: 'cycle', header: 'Ciclo', width: 96, render: (r) => cycleLabel(r.cycle) },
            {
              key: 'value',
              header: 'Valor',
              width: COLUMN_WIDTH.money,
              align: 'right',
              render: (r) => (
                <div>
                  {r.isComplimentary ? 'R$ 0,00' : money(r.value)}
                  {r.isComplimentary ? (
                    <Sub>Cortesia</Sub>
                  ) : r.customPrice ? (
                    <Sub>Valor negociado</Sub>
                  ) : null}
                </div>
              ),
            },
            {
              key: 'status',
              header: 'Situação',
              width: 120,
              render: (r) => (
                <StatusBadge
                  kind="subscription"
                  status={r.status}
                  label={
                    r.status === 'PENDING_PAYMENT' && !r.asaasSubscriptionId
                      ? 'Cobrança pendente de emissão'
                      : undefined
                  }
                />
              ),
            },
            {
              key: 'type',
              header: 'Forma',
              width: COLUMN_WIDTH.short,
              render: (r) => billingTypeLabel(r.billingType),
            },
            {
              key: 'period',
              width: 216,
              header: 'Período',
              render: (r) =>
                r.currentPeriodStart ? (
                  <>
                    {date(r.currentPeriodStart)} – {date(r.currentPeriodEnd)}
                    {periodAhead(r.currentPeriodStart) && (
                      <span className="block text-xs text-muted-foreground">Já pago, ainda vai começar</span>
                    )}
                  </>
                ) : (
                  '—'
                ),
            },
            {
              key: 'pending',
              width: 160,
              header: 'Mudança agendada',
              render: (r) => {
                const cancels = r.cancelAt && r.status !== 'CANCELED' ? `Cancela em ${date(r.cancelAt)}` : '';
                const change = scheduledChange(r);
                if (!change) return cancels || '—';
                return (
                  <>
                    <Icon name="arrow-right" size="sm" className="align-[-4px]" /> {change}
                    {cancels && <Sub>{cancels}</Sub>}
                  </>
                );
              },
            },
          ]}
          rowMenuLabel={(r) => `Ações para ${r.tenant.name}`}
          rowMenu={(r) => [
            {
              hidden: !perms.canClients,
              label: 'Abrir escritório',
              onClick: () => navigate(officePath(r.tenant.id)),
            },
            {
              label: 'Alterar plano',
              onClick: () => setAct({ s: r, a: 'plan' }),
              hidden: !perms.canBilling || ['CANCELED', 'PENDING_PAYMENT'].includes(r.status) || !!r.cancelAt,
            },
            {
              label: 'Trocar forma de pagamento',
              onClick: () => setAct({ s: r, a: 'billingType' }),
              hidden: !perms.canBilling || r.isComplimentary || !r.asaasSubscriptionId,
            },
            {
              label: 'Cancelar mudança agendada',
              onClick: () => setAct({ s: r, a: 'unschedule' }),
              hidden: !perms.canBilling || !r.pendingPlan,
            },
            {
              label: 'Descartar contratação pendente',
              onClick: () => setAct({ s: r, a: 'abandon' }),
              hidden: !perms.canBilling || r.status !== 'PENDING_PAYMENT',
            },
            {
              label: r.status === 'PENDING_PAYMENT' ? 'Verificar emissão' : 'Atualizar situação',
              onClick: () => setAct({ s: r, a: 'sync' }),
              hidden: !perms.canBilling || (!r.asaasSubscriptionId && r.status !== 'PENDING_PAYMENT'),
            },
            {
              label: 'Reativar',
              onClick: () => setAct({ s: r, a: 'reactivate' }),
              hidden: !perms.canBilling || !(r.status === 'CANCELED' || r.cancelAt),
            },
            {
              label: 'Copiar código no provedor',
              onClick: () => void copyText(r.asaasSubscriptionId!, toast, 'Código copiado.'),
              hidden: !r.asaasSubscriptionId,
            },
            {
              label: 'Cancelar assinatura',
              onClick: () => setAct({ s: r, a: 'cancel' }),
              hidden: !perms.canBilling || ['CANCELED', 'PENDING_PAYMENT'].includes(r.status) || !!r.cancelAt,
              danger: true,
            },
          ]}
        />
        {listing.pagination && <Pagination {...listing.pagination} />}
      </FilterSectionLayout>
      {act?.a === 'plan' && (
        <ChangePlanModal
          endpoint={`/superadmin/subscriptions/${act.s.id}/change-plan`}
          current={{
            tenantId: act.s.tenant.id,
            planCode: act.s.plan.code,
            cycle: act.s.cycle,
            customPrice: act.s.customPrice,
          }}
          onClose={() => setAct(null)}
          onDone={refresh}
        />
      )}
      {act?.a === 'cancel' && (
        <CancelSubscriptionModal
          endpoint={`/superadmin/subscriptions/${act.s.id}/cancel`}
          name={act.s.tenant.name}
          periodEnd={act.s.currentPeriodEnd}
          onClose={() => setAct(null)}
          onDone={refresh}
        />
      )}
      {act && act.a !== 'plan' && act.a !== 'cancel' && (
        <SubActionModal
          sub={act.s}
          action={act.a}
          plans={plans}
          onClose={() => setAct(null)}
          onDone={refresh}
        />
      )}
    </>
  );
}

function SubActionModal({
  sub,
  action,
  plans,
  onClose,
  onDone,
}: {
  sub: SubRow;
  action: Exclude<Act, 'plan' | 'cancel'>;
  plans: ReturnType<typeof usePlanOptions>;
  onClose: () => void;
  onDone: () => void;
}) {
  const toast = useToast();
  const [billingType, setBillingType] = useState<string>(planBillingType(sub.billingType));
  const [chosenPlan, setChosenPlan] = useState(sub.plan.code);
  const [cycle, setCycle] = useState<'MONTHLY' | 'YEARLY'>(sub.cycle);
  const recontract = action === 'reactivate' && sub.status === 'CANCELED';
  const activePlans = plans.options.filter((p) => p.isActive);
  // Plano que saiu do catálogo não é contratado de novo: o campo espera a escolha de outro.
  const planCode = activePlans.some((p) => p.value === chosenPlan) ? chosenPlan : '';
  const quote = useReactivationQuote(sub.id, { planCode, cycle }, recontract);
  const base = `/superadmin/subscriptions/${sub.id}`;
  const m = useMutation({
    mutationFn: () => {
      switch (action) {
        case 'billingType':
          return api.post(`${base}/billing-type`, { billingType });
        case 'reactivate':
          return api.post(
            `${base}/reactivate`,
            recontract ? { planCode, cycle, quoteToken: quote.data?.quoteToken } : {},
          );
        case 'sync':
          return api.post(`${base}/sync`);
        case 'unschedule':
          return api.del(`${base}/scheduled-change`);
        case 'abandon':
          return api.post(`${base}/abandon-checkout`);
      }
    },
    onMutate: () =>
      toast.loading(
        {
          billingType: 'Alterando forma de pagamento…',
          reactivate: 'Reativando assinatura…',
          sync: 'Atualizando assinatura…',
          unschedule: 'Cancelando mudança agendada…',
          abandon: 'Descartando contratação pendente…',
        }[action],
      ),
    onSuccess: (r: any, _v, id) => {
      toast.success(
        {
          billingType: 'Forma de pagamento alterada.',
          reactivate: 'Assinatura reativada.',
          sync:
            r?.status === 'PENDING_PAYMENT' && !r?.asaasSubscriptionId
              ? 'Emissão em verificação. A mesma contratação será acompanhada.'
              : 'Situação atualizada.',
          unschedule: 'Mudança agendada cancelada.',
          abandon: 'Contratação descartada; o escritório voltou à situação anterior.',
        }[action],
        { id },
      );
      onDone();
      onClose();
    },
    onError: (e, _v, id) => {
      toast.error(errorMessage(e), { id });
      if (recontract) void quote.refetch();
    },
  });
  const titles = {
    billingType: ['Trocar forma de pagamento?', 'Trocar forma'],
    reactivate: ['Reativar assinatura?', 'Reativar'],
    sync: ['Atualizar com os dados do provedor de pagamentos?', 'Atualizar'],
    unschedule: ['Cancelar mudança agendada?', 'Cancelar mudança'],
    abandon: ['Descartar contratação pendente?', 'Descartar contratação'],
  } as const;
  const [title, label] = titles[action];
  return (
    <FormModal
      open
      onClose={onClose}
      title={title}
      danger={action === 'abandon'}
      confirmLabel={label}
      onConfirm={() => m.mutate()}
      loading={m.isPending}
      disabled={recontract && (!quote.isSuccess || quote.isFetching)}
    >
      <p className="m-0">
        Escritório <strong>{sub.tenant.name}</strong> · plano {sub.plan.name}
      </p>
      {action === 'billingType' && (
        <>
          <Field label="Forma de pagamento" required>
            <Select
              aria-label="Forma de pagamento"
              value={billingType}
              onChange={(e) => setBillingType(e.target.value)}
              options={BILLING_TYPE_OPTIONS}
            />
          </Field>
          <p className="muted m-0">A nova forma vale para as cobranças em aberto e as próximas.</p>
        </>
      )}
      {recontract && (
        <div className="grid-2">
          <Field label="Plano" required>
            <Select
              aria-label="Plano"
              placeholder={plans.isError ? plans.placeholder : 'Selecione'}
              value={planCode}
              onChange={(e) => setChosenPlan(e.target.value)}
              options={activePlans}
            />
          </Field>
          <Field label="Ciclo">
            <RadioGroup
              value={cycle}
              onChange={setCycle}
              options={CYCLE_OPTIONS as { value: 'MONTHLY' | 'YEARLY'; label: string }[]}
            />
          </Field>
        </div>
      )}
      {recontract && !sub.isComplimentary && (
        <p className="m-0">
          Uma nova fatura do plano escolhido é emitida. Se o escritório não tem dados de cobrança, use “Enviar
          contratação” na página dele.
        </p>
      )}
      {recontract && <ReactivationQuote quote={quote} />}
      {action === 'abandon' && (
        <p className="m-0">
          A recorrência e as faturas em aberto no provedor serão canceladas, e o escritório volta à situação
          anterior ao checkout (teste ou plano atual). Use quando o cliente desistir ou a contratação travar.
        </p>
      )}
      {action === 'reactivate' && sub.status !== 'CANCELED' && (
        <p className="m-0">O cancelamento agendado será desfeito e a assinatura continua ativa.</p>
      )}
    </FormModal>
  );
}
