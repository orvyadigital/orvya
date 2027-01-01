import { useId, useState } from 'react';
import { Banner, Field, MoneyInput, Select, Switch, Textarea, TextInput } from '@orvya/ui';
import { money, plural } from '@/lib/format';
import { useOdsAction } from '../client';
import { FormSection, listError, numberOrNull, RecordDrawer, SwitchText } from './common';
import {
  PLAN_LIMITS,
  PLAN_SITUATIONS,
  planSituation,
  type LimitKey,
  type OdsPlan,
  type PlansProps,
} from './types';

const BADGES = ['Mais popular', 'Melhor custo-benefício', 'Recomendado'];
const CYCLES = [
  { value: 'monthly', label: 'Mensal' },
  { value: 'yearly', label: 'Anual' },
];
const FEATURE_OPTIONS = [
  { value: 'inherit', label: 'Padrão' },
  { value: 'on', label: 'Incluída' },
  { value: 'off', label: 'Não incluída' },
];
const SITE_FIELDS = [
  'monthly_plan_id',
  'sort_order',
  'badge',
  'description',
  'benefits',
  'cta_label',
  'purchasable',
];
/** Dias do plano gratuito quando nada foi informado. */
const FREE_DAYS = 30;
export const perCycle = (cycle: string) => (cycle === 'yearly' ? 'ano' : 'mês');
const text = (value: number | null | undefined) =>
  value === null || value === undefined ? '' : String(value);

/** Plano novo começa sem WhatsApp, SMS e links curtos (0); em branco é ilimitado. */
const newLimit = (key: LimitKey) => (key === 'max_users' || key === 'max_envelopes_month' ? '' : '0');

/** Cadastro do plano: preço, limites, funcionalidades e venda no site. */
export function PlanDrawer({
  plan,
  featureRows,
  monthlyPlans,
  siteUrl,
  onClose,
}: Pick<PlansProps, 'featureRows' | 'monthlyPlans' | 'siteUrl'> & {
  plan: OdsPlan | null;
  onClose: () => void;
}) {
  const { run, pending, errors } = useOdsAction();
  const badgesId = useId();
  const adjustable = featureRows.filter((f) => !f.base);
  const always = featureRows.filter((f) => f.base).map((f) => f.name);
  const [form, setForm] = useState({
    name: plan?.name ?? '',
    price: plan?.price ?? '0.00',
    discount_pct: text(plan?.discount_pct ?? 0),
    trial_days: text(
      plan && Number(plan.price) <= 0 ? plan.trial_days || FREE_DAYS : (plan?.trial_days ?? 0),
    ),
    cycle: plan?.cycle ?? 'monthly',
    active: plan?.active ?? true,
    is_public: plan?.is_public ?? false,
    purchasable: plan?.purchasable ?? true,
    sort_order: text(plan?.sort_order ?? 0),
    badge: plan?.badge ?? '',
    description: plan?.description ?? '',
    benefits: (plan?.benefits ?? []).join('\n'),
    cta_label: plan?.cta_label ?? '',
    monthly_plan_id: text(plan?.monthly_plan_id),
  });
  const [limits, setLimits] = useState(
    () =>
      Object.fromEntries(
        PLAN_LIMITS.map((l) => [l.key, plan ? text(plan[l.key]) : newLimit(l.key)]),
      ) as Record<LimitKey, string>,
  );
  const [features, setFeatures] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      adjustable.map((f) => {
        const value = plan?.features[f.key];
        return [f.key, value === undefined ? 'inherit' : value ? 'on' : 'off'];
      }),
    ),
  );
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));
  const usage = !!plan?.usage_based;
  const paid = Number(form.price) > 0;
  const percent = Math.min(99, Math.max(0, Math.trunc(Number(form.discount_pct) || 0)));
  // Como no servidor: o desconto é arredondado em centavos.
  const price = Number(form.price) || 0;
  const discounted = Math.round((price - Math.round(price * percent) / 100) * 100) / 100;
  const showSite = form.is_public || SITE_FIELDS.some((key) => !!listError(errors, key));

  const submit = async () => {
    const body = {
      ...form,
      // Plano gratuito não tem desconto; nele, os dias são a duração.
      discount_pct: paid ? Number(form.discount_pct) || 0 : 0,
      trial_days: paid ? Number(form.trial_days) || 0 : Number(form.trial_days) || FREE_DAYS,
      ...Object.fromEntries(PLAN_LIMITS.map((l) => [l.key, numberOrNull(limits[l.key])])),
      features: Object.fromEntries(
        Object.entries(features).map(([key, value]) => [key, value === 'inherit' ? null : value === 'on']),
      ),
      sort_order: Number(form.sort_order) || 0,
      badge: form.badge.trim() || null,
      description: form.description.trim() || null,
      cta_label: form.cta_label.trim() || null,
      benefits: form.benefits
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean),
      monthly_plan_id: form.cycle === 'yearly' && form.monthly_plan_id ? Number(form.monthly_plan_id) : null,
    };
    if (await (plan ? run('PUT', `/planos/${plan.id}`, body) : run('POST', '/planos', body))) onClose();
  };
  const name = (
    <Field label="Nome" required error={errors.name}>
      <TextInput maxLength={100} value={form.name} onChange={(e) => set({ name: e.target.value })} />
    </Field>
  );
  return (
    <RecordDrawer
      title={plan ? `Editar plano · ${plan.name}` : 'Novo plano'}
      confirmLabel={plan ? 'Salvar' : 'Criar plano'}
      loading={pending}
      onSave={() => void submit()}
      onClose={onClose}
    >
      {usage ? (
        <FormSection
          title="Plano"
          hint="Sem mensalidade nem limites do plano: a conta paga pelos envelopes do mês. Os preços ficam na aba Pague pelo uso."
        >
          {name}
        </FormSection>
      ) : (
        <>
          <FormSection title="Preço">
            {name}
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Preço" required error={errors.price} hint="Zero para um plano gratuito.">
                <MoneyInput value={form.price} onChange={(value) => set({ price: value ?? '' })} />
              </Field>
              <Field label="Ciclo" error={errors.cycle}>
                <Select
                  value={form.cycle}
                  options={CYCLES}
                  onChange={(e) => set({ cycle: e.target.value })}
                />
              </Field>
              <Field
                label="Desconto (%)"
                error={errors.discount_pct}
                hint={
                  !paid
                    ? 'Plano gratuito não tem desconto.'
                    : percent > 0
                      ? `${money(discounted)} por ${perCycle(form.cycle)} com desconto, em todas as renovações. Mudar depois não altera quem já assina.`
                      : '0 = sem desconto. Vale para quem contratar enquanto ele estiver no plano, em todas as renovações.'
                }
              >
                <TextInput
                  type="number"
                  min={0}
                  max={99}
                  disabled={!paid}
                  value={form.discount_pct}
                  onChange={(e) => set({ discount_pct: e.target.value })}
                />
              </Field>
              <Field
                label={paid ? 'Teste grátis (dias)' : 'Duração (dias)'}
                error={errors.trial_days}
                hint={
                  paid
                    ? '0 = sem teste. Sem cartão e um por conta: no fim, sem assinatura, a conta volta ao gratuito (se os dias grátis dela ainda valerem) ou para de enviar envelopes até contratar.'
                    : 'Por quantos dias o plano gratuito vale para a conta, contando o dia do cadastro.'
                }
              >
                <TextInput
                  type="number"
                  min={paid ? 0 : 1}
                  max={365}
                  value={form.trial_days}
                  onChange={(e) => set({ trial_days: e.target.value })}
                />
              </Field>
            </div>
            {!paid && (
              <p className="m-0 text-sm text-muted-foreground">
                Plano gratuito é o de entrada do cadastro (Experimente grátis): vale os dias acima, só no
                cadastro e uma vez por conta. No fim, sem um plano pago, a conta para de enviar envelopes até
                contratar outro plano. O plano Interno, da operação, e as contas com cortesia ficam de fora.
              </p>
            )}
          </FormSection>
          <FormSection
            title="Limites"
            hint="Em branco, ilimitado. O armazenamento é ilimitado em todos os planos."
          >
            <div className="grid gap-4 sm:grid-cols-2">
              {PLAN_LIMITS.map((l) => (
                <Field
                  key={l.key}
                  label={l.label}
                  error={errors[l.key]}
                  hint={'hint' in l ? l.hint : undefined}
                >
                  <TextInput
                    type="number"
                    min={0}
                    placeholder="Ilimitado"
                    value={limits[l.key]}
                    onChange={(e) => setLimits((v) => ({ ...v, [l.key]: e.target.value }))}
                  />
                </Field>
              ))}
            </div>
            <LimitImpact plan={plan} limits={limits} />
            <p className="m-0 text-sm text-muted-foreground">
              No WhatsApp e no SMS da plataforma contam convites, lembretes, avisos de envelope e o código de
              quem assina. Não contam a confirmação do celular, a recuperação de senha e os lembretes de
              cobrança.
            </p>
          </FormSection>
        </>
      )}
      <FormSection title="Funções" hint="Padrão segue o ajuste global de cada função.">
        <ul className="m-0 list-none divide-y divide-border rounded-lg border border-solid border-border p-0">
          {adjustable.map((f) => (
            <li key={f.key} className="flex min-h-14 items-center justify-between gap-3 px-4 py-2.5">
              <div className="min-w-0">
                <p className="m-0 text-sm">{f.name}</p>
                {features[f.key] === 'inherit' && (
                  <p className="m-0 text-xs text-muted-foreground">
                    {f.default_enabled ? 'Ligada' : 'Desligada'} no global
                  </p>
                )}
              </div>
              <div className="w-36 shrink-0">
                <Select
                  aria-label={f.name}
                  value={features[f.key]}
                  options={FEATURE_OPTIONS}
                  onChange={(e) => setFeatures((v) => ({ ...v, [f.key]: e.target.value }))}
                />
              </div>
            </li>
          ))}
        </ul>
        {always.length > 0 && (
          <p className="m-0 text-sm text-muted-foreground">
            Em todos os planos, sem ajuste por plano: {always.join(', ')}.
          </p>
        )}
      </FormSection>
      <FormSection
        title="Venda e site"
        hint={
          <>
            O cartão do plano na página de planos do site e em Configurações › Plano e cobrança do app. Preço,
            limites e funções entram sozinhos; a economia do anual sai dos preços.{' '}
            {siteUrl && (
              <a href={siteUrl} target="_blank" rel="noopener noreferrer">
                Ver no site
              </a>
            )}
          </>
        }
      >
        <Field
          label="Situação"
          error={errors.active ?? errors.is_public}
          hint="Vendendo: aparece no site e no app. Interno: só a equipe coloca contas nele. Arquivado: vale só para quem já usa."
        >
          <Select
            aria-label="Situação do plano"
            value={planSituation(form).value}
            options={PLAN_SITUATIONS}
            // Arquivar guarda se ele estava no site, para voltar como era.
            onChange={(e) =>
              set(
                e.target.value === 'archived'
                  ? { active: false }
                  : { active: true, is_public: e.target.value === 'selling' },
              )
            }
          />
        </Field>
        {showSite && (
          <>
            <Field error={errors.purchasable}>
              <Switch
                checked={form.purchasable}
                onChange={(purchasable) => set({ purchasable })}
                label={
                  <SwitchText
                    label="Contratação online"
                    hint="Desligado, o botão leva para o contato com a equipe."
                  />
                }
              />
            </Field>
            {form.cycle === 'yearly' && (
              <Field
                label="Mesmo plano no ciclo mensal"
                error={errors.monthly_plan_id}
                hint="Mensal e anual viram um cartão só, com os textos do plano mensal."
              >
                <Select
                  value={form.monthly_plan_id}
                  onChange={(e) => set({ monthly_plan_id: e.target.value })}
                  placeholder="Nenhum (só anual)"
                  options={monthlyPlans
                    .filter((m) => m.id !== plan?.id)
                    .map((m) => ({ value: String(m.id), label: `${m.name} · ${money(m.price)} por mês` }))}
                />
              </Field>
            )}
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Ordem" error={errors.sort_order} hint="Menor aparece primeiro.">
                <TextInput
                  type="number"
                  min={0}
                  value={form.sort_order}
                  onChange={(e) => set({ sort_order: e.target.value })}
                />
              </Field>
              <Field label="Selo" error={errors.badge}>
                <TextInput
                  maxLength={40}
                  list={badgesId}
                  placeholder="Ex.: Mais popular"
                  value={form.badge}
                  onChange={(e) => set({ badge: e.target.value })}
                />
              </Field>
              <datalist id={badgesId}>
                {BADGES.map((b) => (
                  <option key={b} value={b} />
                ))}
              </datalist>
            </div>
            <Field label="Para quem é" error={errors.description}>
              <TextInput
                maxLength={200}
                placeholder="Ex.: Para escritórios e pequenas empresas com equipe."
                value={form.description}
                onChange={(e) => set({ description: e.target.value })}
              />
            </Field>
            <Field
              label="Destaques extras"
              error={listError(errors, 'benefits')}
              hint="Um por linha, até 8. Limites e funções já entram no cartão."
            >
              <Textarea
                rows={3}
                placeholder="Ex.: Suporte por e-mail"
                value={form.benefits}
                onChange={(e) => set({ benefits: e.target.value })}
              />
            </Field>
            <Field label="Texto do botão" error={errors.cta_label}>
              <TextInput
                maxLength={40}
                placeholder="Padrão: Assinar agora (ou Começar grátis)"
                value={form.cta_label}
                onChange={(e) => set({ cta_label: e.target.value })}
              />
            </Field>
          </>
        )}
      </FormSection>
    </RecordDrawer>
  );
}

/** Quantas contas o novo limite alcança, antes de salvar. O menor, para quem já paga, só vale na renovação. */
function LimitImpact({ plan, limits }: { plan: OdsPlan | null; limits: Record<LimitKey, string> }) {
  const reach = plan?.reach;
  if (!plan || !reach) return null;
  const next = (key: LimitKey) => numberOrNull(limits[key]) ?? Infinity;
  const saved = (key: LimitKey) => plan[key] ?? Infinity;
  const changed = PLAN_LIMITS.map((l) => l.key).filter((key) => next(key) !== saved(key));
  if (!changed.length) return null;
  const accounts = Math.max(...changed.map((key) => reach[key].accounts));
  const later = Math.max(
    0,
    ...changed.filter((key) => next(key) < saved(key)).map((key) => reach[key].paying),
  );
  if (!accounts) return <Banner tone="info">Nenhuma conta muda: as deste plano têm limite próprio.</Banner>;
  return (
    <Banner tone="warning">
      Muda para {plural(accounts, 'conta', 'contas')}, ao salvar.
      {later > 0 &&
        ` O limite menor, para ${later === 1 ? 'a que já paga' : `as ${later.toLocaleString('pt-BR')} que já pagam`}, só vale na renovação de cada uma.`}
    </Banner>
  );
}
