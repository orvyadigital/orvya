import { useState } from 'react';
import { CalendarInput, Checkbox, Field, Switch, TextInput, TimeInput } from '@orvya/ui';
import { money } from '@/lib/format';
import { useOdsAction } from '../client';
import { FormSection, listError, numberOrNull, RecordDrawer, SwitchText } from './common';
import type { CouponCycle, CouponsProps, OdsCoupon } from './types';

const CYCLES: { value: CouponCycle; label: string }[] = [
  { value: 'monthly', label: 'Mensal' },
  { value: 'yearly', label: 'Anual' },
];
const START_OF_DAY = '00:00';
const END_OF_DAY = '23:59';
const split = (local: string | null) => {
  const [day = '', time = ''] = (local ?? '').split('T');
  return { day, time };
};
const toggled = <T,>(list: T[], value: T, on: boolean) =>
  on ? [...list.filter((v) => v !== value), value] : list.filter((v) => v !== value);
/** As mesmas opções marcadas, em qualquer ordem. */
const same = <T,>(a: T[], b: T[]) => a.length === b.length && a.every((v) => b.includes(v));

/** Cadastro do cupom: o desconto, onde vale, quando vale e o uso. Código e desconto não mudam depois de criar. */
export function CouponDrawer({
  coupon,
  plans,
  maxPct,
  minCharge,
  onClose,
}: Pick<CouponsProps, 'plans' | 'maxPct' | 'minCharge'> & { coupon: OdsCoupon | null; onClose: () => void }) {
  const { run, pending, errors } = useOdsAction();
  const [form, setForm] = useState({
    code: coupon?.code ?? '',
    discount_pct: coupon ? String(coupon.discount_pct) : '',
    description: coupon?.description ?? '',
    max_redemptions: coupon?.max_redemptions ? String(coupon.max_redemptions) : '',
    plan_ids: coupon?.plan_ids ?? [],
    cycles: coupon?.cycles ?? [],
    active: coupon?.active ?? true,
  });
  const [starts, setStarts] = useState(() => split(coupon?.starts_at_local ?? null));
  const [ends, setEnds] = useState(() => split(coupon?.ends_at_local ?? null));
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));
  // Planos do cupom que a lista não tem mais: aparecem juntos, para a pessoa saber deles e poder desmarcar.
  const gone = (coupon?.plan_ids ?? []).filter((id) => !plans.some((p) => p.id === id));

  // Efeito nos planos e ciclos marcados: o primeiro preço, e os que ficariam abaixo do mínimo por cobrança.
  const pct = Math.min(maxPct, Math.max(0, Math.trunc(Number(form.discount_pct) || 0)));
  const examples = plans
    .filter((p) => !form.plan_ids.length || form.plan_ids.includes(p.id))
    .flatMap((p) =>
      CYCLES.filter((c) => !form.cycles.length || form.cycles.includes(c.value)).flatMap((c) => {
        const from = p.prices[c.value];
        if (from === undefined) return [];
        const to = Math.round((from - Math.round(from * pct) / 100) * 100) / 100;
        return [{ label: `${p.name} ${c.label.toLowerCase()}`, from, to }];
      }),
    );
  const tooLow = examples.filter((e) => e.to < minCharge);

  const submit = async () => {
    const at = ({ day, time }: typeof starts, whole: string) => (day ? `${day}T${time || whole}` : null);
    const body = {
      description: form.description.trim() || null,
      starts_at: at(starts, START_OF_DAY),
      ends_at: at(ends, END_OF_DAY),
      max_redemptions: numberOrNull(form.max_redemptions),
      // Na edição, só vão se mudaram: o ODSign mantém os do cupom e não recusa o resto por um plano que já saiu.
      ...(coupon && same(form.plan_ids, coupon.plan_ids) ? {} : { plan_ids: form.plan_ids }),
      ...(coupon && same(form.cycles, coupon.cycles) ? {} : { cycles: form.cycles }),
      active: form.active,
    };
    const result = coupon
      ? await run('PUT', `/planos/cupons/${coupon.id}`, body)
      : await run('POST', '/planos/cupons', {
          ...body,
          code: form.code.trim(),
          discount_pct: numberOrNull(form.discount_pct),
        });
    if (result) onClose();
  };
  const plansError = listError(errors, 'plan_ids');
  const cyclesError = listError(errors, 'cycles');
  return (
    <RecordDrawer
      title={coupon ? `Editar cupom ${coupon.code}` : 'Novo cupom'}
      confirmLabel={coupon ? 'Salvar' : 'Criar cupom'}
      loading={pending}
      onSave={() => void submit()}
      onClose={onClose}
    >
      <FormSection
        title="Desconto"
        hint="Incide sobre o preço já com o desconto do plano e vale em todas as renovações, enquanto o plano e o ciclo forem mantidos."
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label="Código"
            required
            error={errors.code}
            hint={
              coupon
                ? 'O código não muda depois de criar.'
                : 'De 3 a 30 letras, números, hífen ou sublinhado. Não muda depois de criar.'
            }
          >
            <TextInput
              maxLength={30}
              autoComplete="off"
              spellCheck={false}
              disabled={!!coupon}
              value={form.code}
              onChange={(e) => set({ code: e.target.value.toUpperCase().replace(/\s+/g, '') })}
            />
          </Field>
          <Field
            label="Desconto (%)"
            required
            error={errors.discount_pct}
            hint={
              coupon ? 'O desconto não muda depois de criar.' : `Até ${maxPct}%. Não muda depois de criar.`
            }
          >
            <TextInput
              type="number"
              min={1}
              max={maxPct}
              disabled={!!coupon}
              value={form.discount_pct}
              onChange={(e) => set({ discount_pct: e.target.value })}
            />
          </Field>
        </div>
        {pct > 0 && examples.length > 0 && (
          <p className="m-0 text-sm text-muted-foreground">
            Ex.: {examples[0].label} de {money(examples[0].from)} por{' '}
            <span className="font-medium text-foreground">{money(examples[0].to)}</span>, em todas as
            renovações.
            {tooLow.length > 0 &&
              ` Em ${tooLow.map((e) => e.label).join(', ')} a cobrança ficaria abaixo de ${money(minCharge)} e o cupom é recusado.`}
          </p>
        )}
      </FormSection>
      <FormSection title="Onde vale">
        <Field
          label="Planos"
          error={plansError}
          hint="Sem nenhum marcado, vale para todos. O plano gratuito e o Interno ficam de fora."
        >
          <div role="group" aria-label="Planos" className="grid gap-3 sm:grid-cols-2">
            {plans.map((p) => (
              <Checkbox
                key={p.id}
                label={p.active ? p.name : `${p.name} (arquivado)`}
                checked={form.plan_ids.includes(p.id)}
                onCheckedChange={(on) => set({ plan_ids: toggled(form.plan_ids, p.id, on === true) })}
              />
            ))}
            {gone.length > 0 && (
              <Checkbox
                label={
                  gone.length === 1
                    ? 'Plano excluído ou que ficou gratuito'
                    : `${gone.length} planos excluídos ou que ficaram gratuitos`
                }
                checked={gone.some((id) => form.plan_ids.includes(id))}
                onCheckedChange={(on) => {
                  const others = form.plan_ids.filter((id) => !gone.includes(id));
                  set({ plan_ids: on === true ? [...others, ...gone] : others });
                }}
              />
            )}
          </div>
        </Field>
        <Field label="Ciclos" error={cyclesError} hint="Sem nenhum marcado, vale para os dois.">
          <div role="group" aria-label="Ciclos" className="flex flex-wrap gap-x-6 gap-y-3">
            {CYCLES.map((c) => (
              <Checkbox
                key={c.value}
                label={c.label}
                checked={form.cycles.includes(c.value)}
                onCheckedChange={(on) => set({ cycles: toggled(form.cycles, c.value, on === true) })}
              />
            ))}
          </div>
        </Field>
      </FormSection>
      <FormSection title="Validade e limite">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Válido a partir de" error={errors.starts_at} hint="Em branco, já vale.">
            <CalendarInput
              type="date"
              value={starts.day}
              max={ends.day || undefined}
              onChange={(day) => setStarts((v) => ({ day, time: day ? v.time || START_OF_DAY : '' }))}
            />
          </Field>
          <Field label="Hora do início" hint="Horário de Brasília.">
            <TimeInput
              disabled={!starts.day}
              value={starts.time}
              onChange={(time) => setStarts((v) => ({ ...v, time }))}
            />
          </Field>
          <Field label="Válido até" error={errors.ends_at} hint="Em branco, sem prazo.">
            <CalendarInput
              type="date"
              value={ends.day}
              min={starts.day || undefined}
              onChange={(day) => setEnds((v) => ({ day, time: day ? v.time || END_OF_DAY : '' }))}
            />
          </Field>
          <Field label="Hora do fim" hint="Inclusive o minuto informado.">
            <TimeInput
              disabled={!ends.day}
              value={ends.time}
              onChange={(time) => setEnds((v) => ({ ...v, time }))}
            />
          </Field>
          <Field label="Limite de usos" error={errors.max_redemptions} hint="Cada conta usa o cupom uma vez.">
            <TextInput
              type="number"
              min={1}
              placeholder="Sem limite"
              value={form.max_redemptions}
              onChange={(e) => set({ max_redemptions: e.target.value })}
            />
          </Field>
        </div>
      </FormSection>
      <FormSection title="Uso">
        <Field label="Descrição" error={errors.description} hint="Uso interno.">
          <TextInput
            maxLength={200}
            value={form.description}
            onChange={(e) => set({ description: e.target.value })}
          />
        </Field>
        <Switch
          checked={form.active}
          onChange={(active) => set({ active })}
          label={
            <SwitchText
              label="Cupom ativo"
              hint="Desligado, não vale para novas contratações. Quem já usou continua com o desconto."
            />
          }
        />
      </FormSection>
    </RecordDrawer>
  );
}
