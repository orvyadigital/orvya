import { useState } from 'react';
import { Button, copyText, EmptyState, Icon, SearchBox, Toolbar, useToast, type MenuItem } from '@orvya/ui';
import { cn } from '@orvya/ui/lib/utils';
import { AddButton } from '@/components/AddButton';
import { dateTime } from '@/lib/format';
import { EntityCard, ENTITY_CARD_GRID, FilterSectionLayout } from '../../kit';
import { useOds, useOdsAction, useOdsPage } from '../client';
import { OdsBadge, OdsLoad, useOdsFilters, type OdsTone } from '../ui';
import { useOdsAsk } from '../shared/actions';
import { matches } from '../plans/common';
import { CouponDrawer } from '../plans/CouponDrawer';
import { CouponUsesDrawer } from '../plans/CouponUsesDrawer';
import { PlansHeader } from '../plans/PlansHeader';
import type { CouponsProps, CouponStatus, OdsCoupon } from '../plans/types';

const STATUS: Record<CouponStatus, { label: string; tone: OdsTone }> = {
  active: { label: 'Ativo', tone: 'success' },
  inactive: { label: 'Inativo', tone: 'neutral' },
  scheduled: { label: 'Agendado', tone: 'info' },
  expired: { label: 'Expirado', tone: 'warning' },
  exhausted: { label: 'Esgotado', tone: 'warning' },
};
const plansLabel = (c: OdsCoupon) =>
  !c.plan_ids.length
    ? 'Todos os planos'
    : c.plan_names.length
      ? `Planos: ${c.plan_names.join(', ')}`
      : 'Planos excluídos';
const cyclesLabel = (c: OdsCoupon) =>
  c.cycles.length === 1 ? (c.cycles[0] === 'yearly' ? 'Anual' : 'Mensal') : 'Todos';
const usesLabel = (c: OdsCoupon) =>
  [
    c.max_redemptions === null
      ? c.used.toLocaleString('pt-BR')
      : `${c.used.toLocaleString('pt-BR')} de ${c.max_redemptions.toLocaleString('pt-BR')}`,
    ...(c.held > 0 ? [`${c.held.toLocaleString('pt-BR')} aguardando pagamento`] : []),
  ].join(' · ');

/** Cupons de desconto que a pessoa informa na página de pagamento ao contratar um plano. */
export default function CouponsPage() {
  const f = useOdsFilters(['view', 'q'] as const, ['view']);
  const q = useOdsPage<CouponsProps>('/planos/cupons');
  const { canWrite } = useOds();
  const { run } = useOdsAction();
  const { askRun } = useOdsAsk();
  const toast = useToast();
  const [editing, setEditing] = useState<OdsCoupon | 'new' | null>(null);
  const [usesOf, setUsesOf] = useState<OdsCoupon | null>(null);
  const p = q.data;
  // O cadastro precisa dos planos: só abre com a página carregada.
  const canCreate = canWrite && !!p;
  const remove = (c: OdsCoupon) =>
    void askRun(
      {
        title: `Excluir o cupom ${c.code}?`,
        details: [
          { label: 'Cupom', value: c.code },
          { label: 'Desconto', value: `${c.discount_pct}%` },
        ],
        body: [
          'O cupom sai de vez e o código deixa de valer na página de pagamento. Quem já assina com ele continua com o desconto.',
          'Não dá para desfazer.',
        ],
        confirm: 'Excluir',
        danger: true,
      },
      'DELETE',
      `/planos/cupons/${c.id}`,
    );
  const menu = (c: OdsCoupon): MenuItem[] => [
    { label: canWrite ? 'Editar' : 'Ver dados', onClick: () => setEditing(c) },
    { label: 'Ver usos', onClick: () => setUsesOf(c) },
    { label: 'Copiar código', onClick: () => void copyText(c.code, toast, `Código ${c.code} copiado.`) },
    {
      label: c.active ? 'Desativar' : 'Ativar',
      hidden: !canWrite,
      onClick: () => void run('PUT', `/planos/cupons/${c.id}`, { active: !c.active }),
    },
    { separator: true, hidden: !canWrite },
    { label: 'Excluir', danger: true, hidden: !canWrite, onClick: () => remove(c) },
  ];
  const view = ['active', 'inactive'].includes(f.values.view) ? f.values.view : '';
  const coupons = (p?.coupons ?? []).filter(
    (c) => (!view || (view === 'active') === c.active) && matches(f.values.q, c.code, c.description),
  );
  const add = canCreate && <AddButton label="Adicionar cupom" onClick={() => setEditing('new')} />;
  return (
    <>
      <PlansHeader page="coupons" actions={add} />
      <OdsLoad query={q}>
        {({ counts, plans, maxPct, minCharge }) => (
          <>
            <FilterSectionLayout
              group={{
                key: 'view',
                title: 'Situação',
                allLabel: 'Todas as situações',
                options: [
                  { value: 'active', label: 'Ativos', count: counts.active },
                  { value: 'inactive', label: 'Inativos', count: counts.inactive },
                ],
              }}
              value={view}
              onChange={(next) => f.set({ view: next })}
            >
              <Toolbar>
                <SearchBox
                  autoComplete="off"
                  inputLabel="Código ou descrição"
                  placeholder="Código ou descrição"
                  value={f.values.q}
                  minLength={2}
                  onCommit={(value) => f.set({ q: value })}
                />
                {f.active && (
                  <Button variant="link" size="sm" onClick={f.clear}>
                    Limpar filtros
                  </Button>
                )}
              </Toolbar>
              {coupons.length ? (
                <>
                  <ul aria-label="Cupons" className={cn(ENTITY_CARD_GRID, 'm-0 list-none p-0')}>
                    {coupons.map((c) => (
                      <li key={c.id} className="min-w-0">
                        {/* O cartão inteiro abre os usos do cupom. */}
                        <EntityCard
                          title={c.code}
                          icon={<Icon name="tag" />}
                          iconActive={c.status === 'active'}
                          description={c.description ?? undefined}
                          onOpen={() => setUsesOf(c)}
                          menu={menu(c)}
                          status={<OdsBadge tone={STATUS[c.status].tone}>{STATUS[c.status].label}</OdsBadge>}
                          facts={[
                            { label: 'Usos', value: usesLabel(c) },
                            { label: 'Válido até', value: c.ends_at ? dateTime(c.ends_at) : 'Sem prazo' },
                            ...(c.status === 'scheduled' && c.starts_at
                              ? [{ label: 'A partir de', value: dateTime(c.starts_at) }]
                              : []),
                            { label: 'Ciclos', value: cyclesLabel(c) },
                          ]}
                        >
                          <p className="m-0 font-heading text-2xl font-semibold tabular-nums">
                            {c.discount_pct}%
                            <span className="ml-1 font-sans text-sm font-normal text-muted-foreground">
                              de desconto
                            </span>
                          </p>
                          <p
                            className="m-0 mt-1 truncate text-sm text-muted-foreground"
                            title={c.plan_names.join(', ') || undefined}
                          >
                            {plansLabel(c)}
                          </p>
                        </EntityCard>
                      </li>
                    ))}
                  </ul>
                  <p className="mt-3 mb-0 text-xs text-muted-foreground">
                    O uso conta quando o pagamento é confirmado; um pedido aguardando pagamento segura a vaga
                    do limite por até 7 dias. Desativar, mudar a validade ou excluir não muda quem já assina
                    com o cupom.
                  </p>
                </>
              ) : f.active ? (
                <EmptyState filtered title="Nenhum cupom encontrado" />
              ) : view ? (
                <EmptyState illustration="coupon" title="Nenhum cupom nesta situação" />
              ) : (
                <EmptyState illustration="coupon" title="Nenhum cupom cadastrado" action={add} />
              )}
            </FilterSectionLayout>
            {editing && (
              <CouponDrawer
                coupon={editing === 'new' ? null : editing}
                plans={plans}
                maxPct={maxPct}
                minCharge={minCharge}
                onClose={() => setEditing(null)}
              />
            )}
          </>
        )}
      </OdsLoad>
      {usesOf && <CouponUsesDrawer coupon={usesOf} onClose={() => setUsesOf(null)} />}
    </>
  );
}
