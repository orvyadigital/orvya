import { useId, useRef } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import type { z } from 'zod';
import { billingSettingsSchema } from '@orvya/shared';
import {
  Field,
  MoneyInput,
  RadioGroup,
  RepeatableRows,
  Skeleton,
  TextInput,
  useDraftGuard,
  useToast,
} from '@orvya/ui';
import { ErrorCard } from '@/components/ErrorCard';
import { SettingsSave, SettingsSection, useFormSource } from '@/components/SettingsSection';
import { api } from '@/lib/api';
import { applyApiErrors, fieldError, onInvalid, withNewerFields } from '@/lib/forms';

const formSchema = billingSettingsSchema.pick({
  nextInvoiceNumber: true,
  taxes: true,
  simplesNacional: true,
});
type Billing = z.output<typeof formSchema>;

export function BillingSettings({ readOnly }: { readOnly: boolean }) {
  const billing = useQuery({
    queryKey: ['financial', 'billing-settings'],
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      api.get<Billing>('/office/billing-settings', undefined, { signal }),
  });
  const { source, dirty, version, reset } = useFormSource(billing.data);
  if (billing.isError && !billing.data)
    return <ErrorCard error={billing.error} onRetry={() => billing.refetch()} />;
  return source ? (
    <BillingForm
      key={version}
      billing={source}
      readOnly={readOnly}
      onDirty={(value) => {
        dirty.current = value;
      }}
      onDiscard={reset}
    />
  ) : (
    <Skeleton height={240} />
  );
}

type BillingFV = z.input<typeof formSchema>;

function BillingForm({
  billing,
  readOnly,
  onDirty,
  onDiscard,
}: {
  billing: Billing;
  readOnly: boolean;
  onDirty: (dirty: boolean) => void;
  onDiscard: () => void;
}) {
  const toast = useToast();
  const qc = useQueryClient();
  const { register, control, handleSubmit, setError, formState, reset } = useForm<BillingFV>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      nextInvoiceNumber: billing.nextInvoiceNumber,
      taxes: billing.taxes,
      simplesNacional: billing.simplesNacional,
    },
  });
  // Depois de salvar, a base é o que foi enviado: voltar um campo ao valor da abertura também é uma alteração.
  const base = useRef<object>(billing);
  const save = useMutation({
    // O número avança a cada fatura emitida, também com esta tela aberta.
    mutationFn: async (v: BillingFV) =>
      api.put(
        '/office/billing-settings',
        withNewerFields(v, base.current, await api.get<Billing>('/office/billing-settings')),
      ),
    onMutate: () => toast.loading('Salvando dados do faturamento…'),
    onSuccess: (_r, values, id) => {
      base.current = values;
      toast.success('Dados do faturamento atualizados.', { id });
      qc.invalidateQueries({ queryKey: ['financial'] });
      qc.invalidateQueries({ queryKey: ['billing'] });
      editor.commit();
      reset(values);
    },
    onError: (e, _v, id) => applyApiErrors(e, setError, toast, id),
  });
  const editor = useDraftGuard(formState.isDirty, save.isPending);
  onDirty(formState.isDirty);
  const err = (p: string) => fieldError(formState.errors, p);
  const submit = handleSubmit((v) => save.mutate(v), onInvalid(toast));
  const formId = useId();
  return (
    <>
      <SettingsSave
        form={formId}
        dirty={formState.isDirty}
        loading={save.isPending}
        disabled={readOnly}
        onDiscard={() => editor.close(onDiscard)}
      />
      <form id={formId} className="flex flex-col gap-4" onSubmit={submit}>
        <SettingsSection title="Numeração" description="O número que a próxima fatura emitida recebe.">
          <Field label="Próxima fatura" required htmlFor="b-next" error={err('nextInvoiceNumber')}>
            <TextInput
              id="b-next"
              type="number"
              min={1}
              {...register('nextInvoiceNumber')}
              invalid={!!err('nextInvoiceNumber')}
            />
          </Field>
        </SettingsSection>
        <SettingsSection
          title="Impostos"
          description="Percentuais retidos sobre os honorários da fatura, a partir do mínimo de cada um."
        >
          <div className="stack-sm">
            <Controller
              control={control}
              name="taxes"
              render={({ field }) => (
                <RepeatableRows
                  items={
                    (field.value ?? []) as {
                      name: string;
                      pct: number | string;
                      minRetention: number | string;
                    }[]
                  }
                  onChange={field.onChange}
                  addLabel="Adicionar imposto"
                  empty={() => ({ name: '', pct: '', minRetention: '' })}
                  render={(t, up, i) => (
                    <div className="grid grid-cols-[minmax(0,1fr)_120px_160px] items-end gap-2 max-[900px]:grid-cols-1">
                      <Field label="Imposto" required error={err(`taxes.${i}.name`)}>
                        <TextInput
                          aria-label="Nome do imposto"
                          value={t.name}
                          onChange={(e) => up({ ...t, name: e.target.value })}
                          invalid={!!err(`taxes.${i}.name`)}
                        />
                      </Field>
                      <Field label="%" required error={err(`taxes.${i}.pct`)}>
                        <TextInput
                          aria-label="Percentual"
                          inputMode="decimal"
                          value={String(t.pct).replace('.', ',')}
                          onChange={(e) => up({ ...t, pct: e.target.value.replace(',', '.') })}
                          invalid={!!err(`taxes.${i}.pct`)}
                        />
                      </Field>
                      <Field label="Mín. retenção" required error={err(`taxes.${i}.minRetention`)}>
                        <MoneyInput
                          aria-label="Mínimo de retenção"
                          value={t.minRetention === '' ? null : String(t.minRetention)}
                          onChange={(v) => up({ ...t, minRetention: v ?? '' })}
                          invalid={!!err(`taxes.${i}.minRetention`)}
                        />
                      </Field>
                    </div>
                  )}
                />
              )}
            />
            <Field label="Simples nacional">
              <Controller
                control={control}
                name="simplesNacional"
                render={({ field }) => (
                  <RadioGroup
                    value={field.value ? 'Y' : 'N'}
                    onChange={(v) => field.onChange(v === 'Y')}
                    options={[
                      { value: 'Y', label: 'Sim' },
                      { value: 'N', label: 'Não' },
                    ]}
                  />
                )}
              />
            </Field>
          </div>
        </SettingsSection>
      </form>
    </>
  );
}
