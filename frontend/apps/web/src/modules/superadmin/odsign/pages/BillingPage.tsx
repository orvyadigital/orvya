import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Banner, Button, Icon, PageHeader, Tabs } from '@orvya/ui';
import { AddButton } from '@/components/AddButton';
import { useUrlTab } from '../../kit';
import { useOds, useOdsPage, type OdsPage } from '../client';
import { odsPath } from '../paths';
import { OdsLoad } from '../ui';
import { OneOffDrawer, SubscriptionDrawer } from '../shared/drawers';
import type { OdsPayment, OdsPlanOption } from '../shared/types';
import { useBillingFilters } from '../billing/filters';
import { PaymentsTab } from '../billing/PaymentsTab';
import { OverdueTab, RemindersTab, type ReminderSettings } from '../billing/settings';
import { SubscriptionsTab, type SubscriptionRow } from '../billing/SubscriptionsTab';
import { UsageTab } from '../billing/UsageTab';
import type { UsageOverview } from '../billing/usage';

interface Props {
  payments: OdsPage<OdsPayment>;
  subscriptions: OdsPage<SubscriptionRow> & { counts: Record<string, number> };
  plans: OdsPlanOption[];
  /** null: o ODSign ainda não tem a cobrança por uso. */
  usage: UsageOverview | null;
  asaasActive: boolean;
  overdueDays: number;
  reminders: ReminderSettings;
  filters: { account: number | null; account_name: string | null };
  periods: Record<string, string>;
  stats: {
    mrr: number;
    overdue_count: number;
    overdue_value: number;
    received_month: number;
    received_month_count: number;
    pending_value: number;
    subscriptions: number;
    courtesy: number;
  };
  counts: Record<string, number>;
}
const TABS = ['payments', 'subscriptions', 'settings', 'usage', 'reminders'] as const;

/** Cobranças do ODSign: faturas, assinaturas, inadimplência, Pague pelo uso e lembretes por SMS. */
export default function BillingPage() {
  const f = useBillingFilters();
  const q = useOdsPage<Props>('/cobrancas', f.query);
  const { has, canWrite } = useOds();
  const [requested, setTab] = useUrlTab(TABS);
  const [charging, setCharging] = useState(false);
  const [editing, setEditing] = useState<SubscriptionRow | 'new' | null>(null);
  const p = q.data;
  const tab = requested === 'usage' && p && !p.usage ? 'payments' : requested;
  const sub = editing === 'new' ? null : editing;
  return (
    <>
      <PageHeader
        title="Cobranças"
        subtitle="Assinaturas e cobranças avulsas das contas."
        actions={
          canWrite &&
          p &&
          (tab === 'payments' ? (
            <>
              <Button variant="outline" onClick={() => setEditing('new')}>
                Adicionar assinatura
              </Button>
              <AddButton label="Cobrança avulsa" onClick={() => setCharging(true)} />
            </>
          ) : tab === 'subscriptions' ? (
            <>
              <Button variant="outline" onClick={() => setCharging(true)}>
                Cobrança avulsa
              </Button>
              <AddButton label="Adicionar assinatura" onClick={() => setEditing('new')} />
            </>
          ) : undefined)
        }
      />
      <OdsLoad query={q}>
        {({ stats, counts, ...d }) => (
          <>
            {!d.asaasActive && (
              <Banner
                tone="warning"
                className="mb-5"
                title="Meio de pagamento desligado"
                action={
                  has('integrations') && (
                    <Link to={odsPath.integrations({ tab: 'asaas' })}>Configurar o meio de pagamento</Link>
                  )
                }
              >
                As cobranças ficam só registradas aqui, sem Pix, boleto ou cartão e sem baixa automática.
              </Banner>
            )}
            <Tabs
              ariaLabel="Cobranças"
              className="mb-5"
              value={tab}
              onChange={setTab}
              items={[
                {
                  key: 'payments',
                  label: 'Faturas',
                  icon: <Icon name="receipt" />,
                  count: Object.values(counts).reduce((sum, n) => sum + Number(n), 0),
                },
                {
                  key: 'subscriptions',
                  label: 'Assinaturas',
                  icon: <Icon name="repeat" />,
                  count: d.subscriptions.counts.all,
                },
                {
                  key: 'settings',
                  label: 'Inadimplência',
                  icon: <Icon name="exclamation-circle" />,
                  status: d.overdueDays
                    ? { tone: 'success', label: 'ligada' }
                    : { tone: 'off', label: 'desligada' },
                },
                {
                  key: 'usage',
                  label: 'Pague pelo uso',
                  icon: <Icon name="wallet" />,
                  count: d.usage?.stats.accounts,
                  hidden: !d.usage,
                },
                {
                  key: 'reminders',
                  label: 'Lembretes por SMS',
                  icon: <Icon name="sms" />,
                  status:
                    (d.reminders.before_enabled && d.reminders.before_ready.ready) ||
                    (d.reminders.overdue_enabled && d.reminders.overdue_ready.ready)
                      ? { tone: 'success', label: 'ligados' }
                      : { tone: 'off', label: 'sem envio' },
                },
              ]}
            />
            {tab === 'payments' && (
              <PaymentsTab
                payments={d.payments}
                counts={counts}
                stats={stats}
                periods={d.periods}
                account={{ id: d.filters.account, name: d.filters.account_name }}
                filters={f}
                refreshing={q.isPlaceholderData}
                onCharge={() => setCharging(true)}
              />
            )}
            {tab === 'subscriptions' && (
              <SubscriptionsTab
                subscriptions={d.subscriptions}
                filters={f}
                refreshing={q.isPlaceholderData}
                onEdit={setEditing}
              />
            )}
            {tab === 'usage' && d.usage && (
              <UsageTab usage={d.usage} filters={f} refreshing={q.isPlaceholderData} />
            )}
            {tab === 'settings' && (
              <OverdueTab
                days={d.overdueDays}
                overdueCount={stats.overdue_count}
                overdueValue={stats.overdue_value}
                gatewayActive={d.asaasActive}
              />
            )}
            {tab === 'reminders' && <RemindersTab reminders={d.reminders} />}
            {editing && (
              <SubscriptionDrawer
                plans={d.plans}
                account={sub && { id: sub.account_id, name: sub.account ?? 'Conta excluída' }}
                // Em teste e na cortesia não há desconto combinado: vale o do plano.
                draft={
                  sub && { ...sub, discount: sub.courtesy || sub.status === 'trial' ? null : sub.discount }
                }
                onClose={() => setEditing(null)}
              />
            )}
            {charging && <OneOffDrawer onClose={() => setCharging(false)} />}
          </>
        )}
      </OdsLoad>
    </>
  );
}
