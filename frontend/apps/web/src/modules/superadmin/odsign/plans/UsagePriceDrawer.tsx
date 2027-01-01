import { useMemo, useState } from 'react';
import { Banner, Button, Field, MoneyInput, Select, TextInput } from '@orvya/ui';
import { date } from '@/lib/format';
import { useOdsAction } from '../client';
import { FormSection, RecordDrawer } from './common';
import type { UsagePrice, UsageProps } from './types';

interface TierDraft {
  up_to: string;
  price: string;
}
const MONEY_FIELDS = ['overage_price', 'minimum', 'link_price', 'custom_link_price'] as const;

/** Tabela de preços do Pague pelo uso. A nova começa com os valores da mais recente: a pessoa muda só o que precisa. */
export function UsagePriceDrawer({
  price,
  prices,
  firstMonth,
  maxTiers,
  onClose,
}: Pick<UsageProps, 'prices' | 'firstMonth' | 'maxTiers'> & {
  price: UsagePrice | null;
  onClose: () => void;
}) {
  const { run, pending, errors, setErrors } = useOdsAction();
  // Os próximos 12 dias 1º, a partir do primeiro permitido.
  const months = useMemo(() => {
    const [year, month] = firstMonth.split('-').map(Number);
    const next = Array.from({ length: 12 }, (_, i) =>
      new Date(Date.UTC(year, month - 1 + i, 1)).toISOString().slice(0, 10),
    );
    return price && !next.includes(price.starts_on) ? [price.starts_on, ...next] : next;
  }, [firstMonth, price]);
  const base: UsagePrice | undefined = price ?? prices[0];
  const [form, setForm] = useState(() => ({
    starts_on: price?.starts_on ?? months.find((m) => !prices.some((p) => p.starts_on === m)) ?? firstMonth,
    free_envelopes: String(base?.free_envelopes ?? 0),
    free_months: String(base?.free_months ?? 0),
    overage_price: base?.overage_price.toFixed(2) ?? '',
    minimum: base?.minimum.toFixed(2) ?? '',
    link_price: base?.link_price.toFixed(2) ?? '',
    custom_link_price: base?.custom_link_price.toFixed(2) ?? '',
  }));
  const [tiers, setTiers] = useState<TierDraft[]>(
    () =>
      base?.tiers.map((t) => ({
        up_to: t.up_to === null ? '' : String(t.up_to),
        price: t.price.toFixed(2),
      })) ?? [{ up_to: '', price: '' }],
  );
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));
  const last = tiers.length - 1;
  const startOf = (i: number) => (i === 0 ? 1 : Number(tiers[i - 1].up_to || 0) + 1);
  const setTier = (i: number, patch: Partial<TierDraft>) =>
    setTiers((list) => list.map((t, index) => (index === i ? { ...t, ...patch } : t)));
  // Os erros são por posição: mudando as faixas, deixam de valer.
  const changeTiers = (next: TierDraft[]) => {
    setErrors({});
    setTiers(next);
  };
  const addTier = () =>
    changeTiers([
      ...tiers.slice(0, last),
      { up_to: String(startOf(last) + 9), price: tiers[last].price },
      tiers[last],
    ]);
  const submit = async () => {
    const body = {
      ...form,
      tiers: tiers.map((t, i) => ({
        up_to: i === last || t.up_to === '' ? null : Number(t.up_to),
        price: t.price,
      })),
    };
    if (await (price ? run('PUT', `/planos/uso/${price.id}`, body) : run('POST', '/planos/uso', body)))
      onClose();
  };
  const moneyField = (key: (typeof MONEY_FIELDS)[number], label: string, hint?: string) => (
    <Field label={label} required error={errors[key]} hint={hint}>
      <MoneyInput value={form[key]} onChange={(value) => set({ [key]: value ?? '' })} />
    </Field>
  );
  return (
    <RecordDrawer
      title={price ? 'Editar tabela de preços' : 'Nova tabela de preços'}
      confirmLabel="Salvar"
      loading={pending}
      onSave={() => void submit()}
      onClose={onClose}
    >
      <Field label="Vale a partir de" required error={errors.starts_on}>
        <Select
          value={form.starts_on}
          onChange={(e) => set({ starts_on: e.target.value })}
          options={months.map((m) => ({ value: m, label: date(m) }))}
        />
      </Field>
      <FormSection
        title="Preço por envelope"
        hint="Cada envelope paga o preço da faixa em que cai. Os grátis não ocupam lugar nas faixas."
      >
        {tiers.map((t, i) => (
          <div key={i} className="grid items-start gap-4 sm:grid-cols-[1fr_1fr_5.5rem]">
            {i < last ? (
              <Field label={`Do ${startOf(i)}º até o`} error={errors[`tiers.${i}.up_to`]}>
                <TextInput
                  type="number"
                  min={startOf(i)}
                  value={t.up_to}
                  onChange={(e) => setTier(i, { up_to: e.target.value })}
                />
              </Field>
            ) : (
              <p className="m-0 self-center text-sm">
                Do {startOf(i)}º em diante
                {errors[`tiers.${i}.up_to`] && (
                  <span className="block text-destructive">{errors[`tiers.${i}.up_to`]}</span>
                )}
              </p>
            )}
            <Field label="Preço" error={errors[`tiers.${i}.price`]}>
              <MoneyInput value={t.price} onChange={(value) => setTier(i, { price: value ?? '' })} />
            </Field>
            {i < last && (
              <Button
                variant="ghost"
                className="sm:mt-6"
                aria-label={`Excluir a faixa ${i + 1}`}
                onClick={() => changeTiers(tiers.filter((_, index) => index !== i))}
              >
                Excluir
              </Button>
            )}
          </div>
        ))}
        {tiers.length < maxTiers && (
          <div>
            <Button variant="outline" onClick={addTier}>
              Nova faixa
            </Button>
          </div>
        )}
        {errors.tiers && <Banner tone="danger">{errors.tiers}</Banner>}
      </FormSection>
      <FormSection title="Grátis, excedente e mínimo">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Envelopes grátis por mês" required error={errors.free_envelopes}>
            <TextInput
              type="number"
              min={0}
              value={form.free_envelopes}
              onChange={(e) => set({ free_envelopes: e.target.value })}
            />
          </Field>
          <Field
            label="Por quantos meses"
            required
            error={errors.free_months}
            hint="Contados do cadastro da conta."
          >
            <TextInput
              type="number"
              min={0}
              value={form.free_months}
              onChange={(e) => set({ free_months: e.target.value })}
            />
          </Field>
          {moneyField('overage_price', 'Excedente, por envelope')}
          {moneyField('minimum', 'Fatura mínima', 'Abaixo dela, o valor vai para o mês seguinte.')}
        </div>
      </FormSection>
      <FormSection
        title="Links curtos"
        hint="Só no Pague pelo uso, na mesma fatura. O final personalizado não paga também o preço do link."
      >
        <div className="grid gap-4 sm:grid-cols-2">
          {moneyField('link_price', 'Link curto criado')}
          {moneyField('custom_link_price', 'Final personalizado, por mês')}
        </div>
      </FormSection>
    </RecordDrawer>
  );
}
