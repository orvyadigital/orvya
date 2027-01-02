import { effectivePlanPromo, type PlanChangePreview } from '@orvya/shared';
import { PlanChangeSummary } from '@/modules/plan/components/PlanChangeSummary';
import { ErrorCard } from '@/components/ErrorCard';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Button,
  DateInput,
  Field,
  FormModal,
  MoneyInput,
  RadioGroup,
  Select,
  Skeleton,
  Spinner,
  useToast,
  Disclosure,
} from '@orvya/ui';
import { api, ApiError, errorMessage } from '@/lib/api';
import { date, money } from '@/lib/format';
import { platformDay } from '../format';
import type { PlanAdmin } from './shared';

// Alterar plano (doc 05 §4.2.5 / doc 06 §A.5.2) — usado em Assinaturas.

type When = 'NOW_PRORATA' | 'NOW_NO_CHARGE' | 'NEXT_RENEWAL';

export function ChangePlanModal({
  endpoint,
  current,
  onClose,
  onDone,
}: {
  endpoint: string;
  current: {
    tenantId?: string;
    planCode?: string | null;
    cycle?: 'MONTHLY' | 'YEARLY' | null;
    customPrice?: string | null;
  };
  onClose: () => void;
  onDone: () => void;
}) {
  const toast = useToast();
  const qc = useQueryClient();
  const plans = useQuery({
    queryKey: ['sa', 'plans', 'active'],
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      api.get<PlanAdmin[]>('/superadmin/plans', { active: 'true' }, { signal }),
  });
  const [planCode, setPlanCode] = useState(current.planCode ?? '');
  const [cycle, setCycle] = useState<'MONTHLY' | 'YEARLY'>(current.cycle ?? 'MONTHLY');
  const [when, setWhen] = useState<When>('NEXT_RENEWAL');
  const [priceChoice, setPriceChoice] = useState<'KEEP' | 'TABLE' | 'CUSTOM'>(
    current.customPrice != null ? 'KEEP' : 'TABLE',
  );
  // O acordo é o preço do ciclo em que foi feito: no outro, não pode ser mantido nem preencher o valor novo. Só o valor
  // zero vale nos dois.
  const keeps = cycle === (current.cycle ?? 'MONTHLY') || Number(current.customPrice) === 0;
  const priceMode = priceChoice === 'KEEP' && !keeps ? 'TABLE' : priceChoice;
  const [typedPrice, setTypedPrice] = useState<string | null>();
  const customPrice = typedPrice === undefined && keeps ? current.customPrice : typedPrice;
  const [capacityUntil, setCapacityUntil] = useState<string | null>(() => platformDay(-30));
  const plan = plans.data?.find((p) => p.code === planCode);
  const price = plan?.prices.find((p) => p.cycle === cycle);

  const params = {
    planCode,
    cycle,
    when,
    customPrice: priceMode === 'KEEP' ? current.customPrice : priceMode === 'TABLE' ? null : customPrice,
  };
  const preview = useQuery({
    queryKey: ['sa', 'plan-change-preview', endpoint, params],
    queryFn: () => api.post<PlanChangePreview>(`${endpoint}/preview`, params),
    enabled: !!planCode && !!price,
    retry: false,
    staleTime: 0,
  });
  const capacity = preview.data?.excess.find((item) => item.key === 'monitoredLawsuits');
  const preserveCapacity = useMutation({
    mutationFn: () =>
      api.put(`/superadmin/tenants/${current.tenantId}/limits`, {
        limits: { monitoredLawsuits: { value: capacity!.used, expiresAt: capacityUntil } },
        reason: 'Manutenção temporária de monitoramentos durante a mudança de plano',
      }),
    onMutate: () => toast.loading('Concedendo capacidade temporária…'),
    onSuccess: (_r, _v, id) => {
      toast.success('Exceção de capacidade concedida. Revise a prévia atualizada antes de trocar o plano.', {
        id,
      });
      void preview.refetch();
      // A ficha por trás desta janela: com os limites antigos, a próxima gravação deles apagaria a exceção.
      void qc.invalidateQueries({ queryKey: ['sa', 'tenant', current.tenantId] });
    },
    onError: (e, _v, id) => toast.error(errorMessage(e), { id }),
  });
  const m = useMutation({
    mutationFn: () =>
      api.post<{
        scheduled: boolean;
        effectiveAt: string | null;
        prorationInvoice: { value: string } | null;
      }>(endpoint, { ...params, quoteToken: preview.data?.quoteToken }),
    // Quem diz quando a mudança vale é o servidor: sem renovação a esperar, como na cortesia, ela vale na hora.
    onMutate: () =>
      toast.loading(
        preview.data?.when === 'NEXT_RENEWAL' ? 'Agendando mudança de plano…' : 'Alterando plano…',
      ),
    onSuccess: (r, _v, id) => {
      toast.success(
        r.prorationInvoice
          ? `Plano alterado. Cobrança proporcional de ${money(r.prorationInvoice.value)} gerada.`
          : r.scheduled
            ? `Mudança agendada para ${date(r.effectiveAt)}.`
            : 'Plano alterado.',
        { id },
      );
      onDone();
      onClose();
    },
    onError: (e, _v, id) => {
      toast.error(errorMessage(e), { id });
      if (e instanceof ApiError && e.code === 'PREVIEW_CHANGED') void preview.refetch();
    },
  });

  return (
    <FormModal
      open
      onClose={onClose}
      title="Alterar plano"
      confirmLabel="Alterar plano"
      onConfirm={() => m.mutate()}
      loading={m.isPending}
      disabled={
        !planCode ||
        !price ||
        !preview.data ||
        preview.isFetching ||
        preview.isError ||
        (priceMode === 'CUSTOM' && customPrice == null)
      }
      size="medium"
    >
      <div className="grid-2">
        <Field label="Plano" required>
          <Select
            aria-label="Plano"
            placeholder="Selecione"
            value={planCode}
            onChange={(e) => setPlanCode(e.target.value)}
            options={(plans.data ?? []).map((p) => ({ value: p.code, label: p.name }))}
          />
        </Field>
        <Field label="Ciclo" required>
          <RadioGroup<'MONTHLY' | 'YEARLY'>
            value={cycle}
            onChange={(next) => {
              setCycle(next);
              setTypedPrice(undefined);
            }}
            options={[
              {
                value: 'MONTHLY',
                label: 'Mensal',
                disabled: !!plan && !plan.prices.some((p) => p.cycle === 'MONTHLY'),
              },
              {
                value: 'YEARLY',
                label: 'Anual',
                disabled: !!plan && !plan.prices.some((p) => p.cycle === 'YEARLY'),
              },
            ]}
          />
        </Field>
      </div>
      {plans.isError && (
        <ErrorCard error={plans.error} onRetry={plans.refetch} title="Não foi possível carregar os planos." />
      )}
      {plans.isLoading && <Skeleton height={48} />}
      {price && (
        <p className="muted m-0">
          Preço de tabela: {money(effectivePlanPromo(price) ?? price.value)} /{' '}
          {cycle === 'YEARLY' ? 'ano' : 'mês'}
        </p>
      )}
      <Field label="Quando" required>
        <RadioGroup<When>
          vertical
          value={when}
          onChange={setWhen}
          options={[
            { value: 'NOW_PRORATA', label: 'Agora com cobrança proporcional' },
            { value: 'NOW_NO_CHARGE', label: 'Agora sem cobrar diferença' },
            { value: 'NEXT_RENEWAL', label: 'Na próxima renovação' },
          ]}
        />
      </Field>
      {current.customPrice != null && (
        <p>
          Valor negociado atual: <strong>{money(current.customPrice)}</strong> por{' '}
          {current.cycle === 'YEARLY' ? 'ano' : 'mês'}.
          {!keeps &&
            ` Ele não vale para o ciclo ${cycle === 'YEARLY' ? 'anual' : 'mensal'}: use o preço de tabela ou informe o novo valor.`}
        </p>
      )}
      <Field label="Valor da assinatura">
        <RadioGroup
          vertical
          value={priceMode}
          onChange={setPriceChoice}
          options={[
            ...(current.customPrice != null && keeps
              ? [{ value: 'KEEP' as const, label: 'Manter o acordo atual' }]
              : []),
            { value: 'TABLE' as const, label: 'Usar o novo preço de tabela (remover acordo)' },
            { value: 'CUSTOM' as const, label: 'Definir outro valor negociado' },
          ]}
        />
      </Field>
      {priceMode === 'CUSTOM' && (
        <Field label={`Valor negociado por ${cycle === 'YEARLY' ? 'ano' : 'mês'}`}>
          <MoneyInput value={customPrice} onChange={setTypedPrice} />
        </Field>
      )}
      {preview.isError ? (
        <ErrorCard error={preview.error} onRetry={preview.refetch} />
      ) : preview.isFetching ? (
        <Spinner compact label="Calculando impacto da mudança…" />
      ) : (
        preview.data && <PlanChangeSummary quote={preview.data} />
      )}
      {capacity && current.tenantId && (
        <Disclosure keepMounted title={`Manter os ${capacity.used} monitoramentos temporariamente`}>
          <p>
            A exceção é registrada no histórico comercial. Escolha uma validade posterior à vigência da
            mudança; ao vencer, os monitoramentos excedentes serão suspensos.
          </p>
          <Field label="Exceção válida até">
            <DateInput aria-label="Exceção válida até" value={capacityUntil} onChange={setCapacityUntil} />
          </Field>
          <Button
            variant="outline"
            loading={preserveCapacity.isPending}
            disabled={!capacityUntil || capacityUntil <= (preview.data?.effectiveAt ?? '')}
            onClick={() => preserveCapacity.mutate()}
          >
            Conceder capacidade temporária
          </Button>
        </Disclosure>
      )}
    </FormModal>
  );
}
