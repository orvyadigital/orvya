import type { ReactNode } from 'react';
import { Icon, PageHeader, Tabs } from '@orvya/ui';
import { useOdsPage } from '../client';
import { odsPath } from '../paths';
import type { CouponsProps, PlansProps } from './types';

type PlanPage = 'plans' | 'functions' | 'coupons' | 'usage' | 'partners';

/** Topo das páginas de Planos: o título, a ação da página e as abas, cada uma com o próprio endereço; planos e cupons com o total. */
export function PlansHeader({ page, actions }: { page: PlanPage; actions?: ReactNode }) {
  const plans = useOdsPage<PlansProps>('/planos');
  const coupons = useOdsPage<CouponsProps>('/planos/cupons');
  return (
    <>
      <PageHeader title="Planos" actions={actions} />
      <Tabs<PlanPage>
        ariaLabel="Planos"
        className="mb-5"
        value={page}
        items={[
          {
            key: 'plans',
            label: 'Planos',
            icon: <Icon name="layer-group" />,
            count: plans.data?.counts.all || undefined,
            to: odsPath.plans(),
          },
          { key: 'functions', label: 'Funções', icon: <Icon name="check-square" />, to: odsPath.functions() },
          {
            key: 'coupons',
            label: 'Cupons',
            icon: <Icon name="tag" />,
            count: coupons.data?.counts.all,
            to: odsPath.coupons(),
          },
          { key: 'usage', label: 'Pague pelo uso', icon: <Icon name="wallet" />, to: odsPath.usagePrices() },
          { key: 'partners', label: 'Parceiros', icon: <Icon name="address-book" />, to: odsPath.partners() },
        ]}
      />
    </>
  );
}
