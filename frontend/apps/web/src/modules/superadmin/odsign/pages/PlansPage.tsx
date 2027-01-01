import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Icon,
  SearchBox,
  Select,
  Toolbar,
  type FilterGroup,
  type MenuItem,
} from '@orvya/ui';
import { cn } from '@orvya/ui/lib/utils';
import { AddButton } from '@/components/AddButton';
import { money, plural } from '@/lib/format';
import { EntityCard, ENTITY_CARD_GRID, FilterSectionLayout } from '../../kit';
import { useOds, useOdsAction, useOdsPage } from '../client';
import { odsPath } from '../paths';
import { OdsLoad, useOdsFilters } from '../ui';
import { useOdsAsk } from '../shared/actions';
import { matches } from '../plans/common';
import { PlansHeader } from '../plans/PlansHeader';
import { perCycle, PlanDrawer } from '../plans/PlanDrawer';
import { PLAN_LIMITS, planSituation, PLAN_SITUATIONS, type OdsPlan, type PlansProps } from '../plans/types';

/** Dias em texto; anos inteiros em anos ("1 ano", como no plano gratuito). */
const days = (n: number) =>
  n >= 365 && n % 365 === 0 ? plural(n / 365, 'ano', 'anos') : plural(n, 'dia', 'dias');

/** Limites do plano em texto (nulo = ilimitado; 0 em WhatsApp, SMS e links curtos = não incluído). */
function limitLines(p: OdsPlan): string[] {
  const channel = (n: number | null, name: string) =>
    n === null
      ? `${name} ilimitado`
      : n === 0
        ? `Sem ${name}`
        : `${n.toLocaleString('pt-BR')} ${name} por mês`;
  const links =
    p.max_short_links_month === null
      ? 'Links curtos ilimitados'
      : p.max_short_links_month === 0
        ? 'Sem links curtos'
        : `${plural(p.max_short_links_month, 'link curto', 'links curtos')} por mês`;
  const endings =
    p.max_custom_links === null
      ? 'finais ilimitados'
      : p.max_custom_links
        ? plural(p.max_custom_links, 'final personalizado', 'finais personalizados')
        : null;
  return [
    p.max_users === null ? 'Usuários ilimitados' : plural(p.max_users, 'usuário', 'usuários'),
    p.max_envelopes_month === null
      ? 'Envelopes ilimitados'
      : `${plural(p.max_envelopes_month, 'envelope', 'envelopes')} por mês`,
    channel(p.max_whatsapp_month, 'WhatsApp'),
    channel(p.max_sms_month, 'SMS'),
    [links, endings].filter(Boolean).join(' e '),
  ];
}

function PlanPrice({ plan: p }: { plan: OdsPlan }) {
  const big = 'm-0 font-heading text-2xl font-semibold tabular-nums';
  const small = 'm-0 mt-1 text-sm text-muted-foreground';
  if (p.usage_based)
    return (
      <div>
        <p className={big}>Por envelope</p>
        <p className={small}>preços na aba Pague pelo uso</p>
      </div>
    );
  if (p.free_days)
    return (
      <div>
        <p className={big}>Grátis</p>
        <p className={small}>por {days(p.free_days)}</p>
      </div>
    );
  return (
    <div>
      <p className={big}>
        {money(p.discount_pct ? p.effective : p.price)}
        <span className="ml-1 font-sans text-sm font-normal text-muted-foreground">/{perCycle(p.cycle)}</span>
      </p>
      {p.discount_pct > 0 && (
        <p className={small}>
          <s>{money(p.price)}</s> · {p.discount_pct}% de desconto
        </p>
      )}
      {p.cycle === 'yearly' && <p className={small}>cerca de {money(p.monthly)} por mês</p>}
      {p.trial_days > 0 && Number(p.price) > 0 && (
        <p className={small}>teste grátis de {days(p.trial_days)}</p>
      )}
    </div>
  );
}

/** Plano em que começam as contas do cadastro público: salva ao escolher. */
function SignupPlan({ signup }: { signup: PlansProps['signup'] }) {
  const { canWrite } = useOds();
  const { run, pending, errors } = useOdsAction();
  const saved = signup.plan_id === null ? '' : String(signup.plan_id);
  const [choice, setChoice] = useState<string | null>(null);
  useEffect(() => setChoice(null), [saved]);
  const change = async (value: string) => {
    setChoice(value);
    if (!(await run('PUT', '/planos/cadastro/plano', { plan_id: value ? Number(value) : null })))
      setChoice(null);
  };
  const fallback = signup.default_plan && !signup.plan_id ? ` (${signup.default_plan})` : '';
  return (
    <Card>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <div className="min-w-48 flex-1">
          <p className="m-0 text-sm font-medium">Plano das novas contas do cadastro</p>
          <p className="m-0 text-xs text-muted-foreground">
            Quem se cadastra pelo Experimente grátis começa neste plano. Os arquivados não aparecem.
          </p>
          {errors.plan_id && <p className="m-0 mt-1 text-xs text-destructive">{errors.plan_id}</p>}
        </div>
        <div className="w-full sm:w-80">
          <Select
            aria-label="Plano das novas contas do cadastro"
            disabled={!canWrite || pending}
            value={choice ?? saved}
            onChange={(e) => void change(e.target.value)}
            placeholder={`Padrão: o plano gratuito${fallback}`}
            options={signup.plans.map((p) => ({
              value: String(p.id),
              label: `${p.name} · ${Number(p.price) ? `${money(p.price)} por ${perCycle(p.cycle)}` : 'grátis'}`,
            }))}
          />
        </div>
      </div>
    </Card>
  );
}

const SITUATION_GROUP: FilterGroup = {
  key: 'view',
  title: 'Situação',
  allLabel: 'Todas as situações',
  options: PLAN_SITUATIONS,
};

/** Planos do ODSign, separados por situação: preço, limites, funções e a venda de cada um. */
export default function PlansPage() {
  const f = useOdsFilters(['view', 'q'] as const, ['view']);
  const q = useOdsPage<PlansProps>('/planos');
  const { canWrite, has } = useOds();
  const { run } = useOdsAction();
  const { askRun } = useOdsAsk();
  const navigate = useNavigate();
  const [editing, setEditing] = useState<OdsPlan | 'new' | null>(null);
  const add = canWrite && <AddButton label="Adicionar plano" onClick={() => setEditing('new')} />;

  /** Só a venda: os textos do site e as funções ficam como estão. */
  const saleBody = (p: OdsPlan, active: boolean) => ({
    name: p.name,
    price: p.price,
    cycle: p.cycle,
    ...Object.fromEntries(PLAN_LIMITS.map((l) => [l.key, p[l.key]])),
    active,
  });
  const archive = (p: OdsPlan) =>
    void askRun(
      {
        title: `Arquivar o plano ${p.name}?`,
        body: ['O plano deixa de ser oferecido; as contas que já o usam continuam com ele.'],
        confirm: 'Arquivar',
      },
      'PUT',
      `/planos/${p.id}`,
      saleBody(p, false),
    );
  const remove = (p: OdsPlan) =>
    void askRun(
      {
        title: `Excluir o plano ${p.name}?`,
        details: [{ label: 'Plano', value: p.name }],
        body: ['O plano sai de vez do catálogo e do site.', 'Não dá para desfazer.'],
        confirm: 'Excluir',
        danger: true,
      },
      'DELETE',
      `/planos/${p.id}`,
    );
  const menu = (p: OdsPlan): MenuItem[] => {
    const locked = p.protected || !canWrite;
    return [
      { label: canWrite ? 'Editar' : 'Ver dados', hidden: p.protected, onClick: () => setEditing(p) },
      {
        label: 'Ver contas neste plano',
        hidden: !has('accounts'),
        onClick: () => navigate(odsPath.accounts({ plan: p.id })),
      },
      p.active
        ? { label: 'Arquivar', hidden: locked, onClick: () => archive(p) }
        : {
            label: 'Reativar',
            hidden: locked,
            onClick: () => void run('PUT', `/planos/${p.id}`, saleBody(p, true)),
          },
      { separator: true, hidden: locked || p.usage_based },
      { label: 'Excluir', danger: true, hidden: locked || p.usage_based, onClick: () => remove(p) },
    ];
  };
  const view = PLAN_SITUATIONS.some((s) => s.value === f.values.view) ? f.values.view : '';
  return (
    <>
      <PlansHeader page="plans" actions={add} />
      <OdsLoad query={q}>
        {(p) => {
          const plans = p.plans.filter(
            (plan) => (!view || planSituation(plan).value === view) && matches(f.values.q, plan.name),
          );
          return (
            <>
              <FilterSectionLayout
                group={{
                  ...SITUATION_GROUP,
                  options: PLAN_SITUATIONS.map((s) => ({
                    ...s,
                    count: p.plans.filter((plan) => planSituation(plan).value === s.value).length,
                  })),
                }}
                value={view}
                onChange={(next) => f.set({ view: next })}
              >
                <Toolbar>
                  <SearchBox
                    inputLabel="Buscar plano"
                    value={f.values.q}
                    onCommit={(value) => f.set({ q: value })}
                  />
                  {f.active && (
                    <Button variant="link" size="sm" onClick={f.clear}>
                      Limpar filtros
                    </Button>
                  )}
                </Toolbar>
                {plans.length ? (
                  <ul aria-label="Planos do ODSign" className={cn(ENTITY_CARD_GRID, 'm-0 list-none p-0')}>
                    {plans.map((plan) => {
                      const situation = planSituation(plan);
                      const accounts = plan.accounts_count.toLocaleString('pt-BR');
                      return (
                        <li key={plan.id} className="min-w-0">
                          <EntityCard
                            title={plan.name}
                            icon={<Icon name="layer-group" />}
                            iconActive={plan.active}
                            description={plan.description ?? undefined}
                            onOpen={plan.protected ? undefined : () => setEditing(plan)}
                            menu={menu(plan)}
                            status={
                              <>
                                <Badge status tone={plan.active ? 'success' : 'neutral'}>
                                  {situation.label}
                                </Badge>
                                {plan.active && plan.is_public && plan.badge && (
                                  <Badge tone="info">{plan.badge}</Badge>
                                )}
                              </>
                            }
                            facts={[
                              {
                                label: 'Contas',
                                value:
                                  has('accounts') && plan.accounts_count ? (
                                    <Link className="relative z-10" to={odsPath.accounts({ plan: plan.id })}>
                                      {accounts}
                                    </Link>
                                  ) : (
                                    accounts
                                  ),
                              },
                              { label: 'Ciclo', value: plan.cycle === 'yearly' ? 'Anual' : 'Mensal' },
                              { label: 'Ordem', value: plan.sort_order },
                            ]}
                          >
                            <PlanPrice plan={plan} />
                            {!plan.usage_based && (
                              <p className="m-0 mt-1 text-xs text-muted-foreground">
                                {limitLines(plan).join(' · ')}
                              </p>
                            )}
                          </EntityCard>
                        </li>
                      );
                    })}
                  </ul>
                ) : f.active ? (
                  <EmptyState
                    filtered
                    title="Nenhum plano encontrado"
                    action={
                      <Button variant="outline" onClick={f.clear}>
                        Limpar filtros
                      </Button>
                    }
                  />
                ) : view ? (
                  <EmptyState illustration="plans" title="Nenhum plano nesta situação" />
                ) : (
                  <EmptyState illustration="plans" title="Nenhum plano cadastrado" action={add} />
                )}
              </FilterSectionLayout>
              <div className="mt-5">
                <SignupPlan signup={p.signup} />
              </div>
              {editing && (
                <PlanDrawer
                  plan={editing === 'new' ? null : editing}
                  featureRows={p.featureRows}
                  monthlyPlans={p.monthlyPlans}
                  siteUrl={p.siteUrl}
                  onClose={() => setEditing(null)}
                />
              )}
            </>
          );
        }}
      </OdsLoad>
    </>
  );
}
