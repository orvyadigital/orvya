import type { ReactNode } from 'react';
import { Icon, PageHeader, Tabs } from '@orvya/ui';
import { useOds } from '../client';
import { odsPath } from '../paths';
import type { OdsCan, OdsCustomerKpis } from './types';

type CustomersPage = 'accounts' | 'users' | 'links';

/** Topo de Contas, Usuários e Links curtos: título, ação e as abas, com o total de cada uma. */
export function CustomersHeader({
  page,
  actions,
  kpis,
  can,
}: {
  page: CustomersPage;
  actions?: ReactNode;
  kpis?: OdsCustomerKpis;
  can?: OdsCan;
}) {
  const { has } = useOds();
  return (
    <>
      <PageHeader title="Contas e usuários" actions={actions} />
      <Tabs<CustomersPage>
        ariaLabel="Contas e usuários"
        className="mb-5"
        value={page}
        items={[
          {
            key: 'accounts',
            label: 'Contas',
            icon: <Icon name="building" />,
            count: kpis && kpis.accounts_active + kpis.accounts_suspended,
            to: odsPath.accounts(),
            hidden: !has('accounts'),
          },
          {
            key: 'users',
            label: 'Usuários',
            icon: <Icon name="users" />,
            count: kpis?.users,
            to: odsPath.users(),
            hidden: !has('users'),
          },
          {
            key: 'links',
            label: 'Links curtos',
            icon: <Icon name="link" />,
            to: odsPath.links(),
            // Sem o domínio curto no ar, não há links para cuidar: a aba só aparece a quem está nela.
            hidden: !has('accounts') || (page !== 'links' && can && !can.links),
          },
        ]}
      />
    </>
  );
}
