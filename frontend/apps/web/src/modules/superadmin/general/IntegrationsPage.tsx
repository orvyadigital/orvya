import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Badge, COLUMN_WIDTH, EmptyState, PageHeader, Table, type Column } from '@orvya/ui';
import { ErrorCard } from '../ui';
import { integrationPath } from '../paths';
import { useIntegrationsOverview } from '../pages/integrations/shared';
import { STATE_TONE, type IntegrationSummary } from '../pages/integrations/types';
import { useOdsPage } from '../odsign/client';
import { OdsKeyCard } from '../odsign/Connection';
import { integrationItems, type IntegrationItem } from '../odsign/integrations/catalog';
import type { IntegrationsProps } from '../odsign/integrations/types';
import { OdsBadge } from '../odsign/ui';
import { pairIntegrations, type Pair } from './integrationPairs';
import { OdsMissing, useOdsAvailable } from './shared';

type Row = Pair<IntegrationSummary, IntegrationItem>;

const Situation = ({ to, label, badge }: { to: string; label: string; badge: ReactNode }) => (
  <Link to={to} aria-label={label} className="inline-flex min-h-8 items-center no-underline hover:opacity-80">
    {badge}
  </Link>
);
const NotUsed = () => <span className="text-xs text-muted-foreground">Não usa</span>;

/** As integrações dos dois apps, um serviço por linha, com a situação em cada um. A configuração abre no app dela. */
export default function IntegrationsPage() {
  const ods = useOdsAvailable('integrations');
  const orvya = useIntegrationsOverview();
  const odsign = useOdsPage<IntegrationsProps>('/integracoes', undefined, { enabled: ods.on });
  const rows = pairIntegrations(orvya.data?.items ?? [], odsign.data ? integrationItems(odsign.data) : []);
  const columns: Column<Row>[] = [
    {
      key: 'service',
      header: 'Serviço',
      width: COLUMN_WIDTH.primary,
      render: (r) => (
        <div className="max-w-56 min-w-0 md:max-w-sm xl:max-w-xl">
          <span className="font-medium">{r.name}</span>
          <p className="m-0 truncate text-xs text-muted-foreground" title={r.description}>
            {r.description}
          </p>
        </div>
      ),
    },
    {
      key: 'orvya',
      header: 'Orvya',
      width: COLUMN_WIDTH.secondary,
      render: ({ name, orvya: i }) =>
        i ? (
          <Situation
            to={integrationPath(i.key)}
            label={`${name} no Orvya: ${i.stateLabel}`}
            badge={
              <Badge status tone={STATE_TONE[i.state]}>
                {i.stateLabel}
              </Badge>
            }
          />
        ) : (
          <NotUsed />
        ),
    },
  ];
  if (ods.on)
    columns.push({
      key: 'odsign',
      header: 'ODSign',
      width: COLUMN_WIDTH.secondary,
      render: ({ name, odsign: i }) =>
        i ? (
          <Situation
            to={i.to}
            label={`${name} no ODSign: ${i.situation.label}`}
            badge={<OdsBadge tone={i.situation.tone}>{i.situation.label}</OdsBadge>}
          />
        ) : (
          <NotUsed />
        ),
    });
  return (
    <>
      <PageHeader title="Integrações" />
      <OdsMissing module="integrations" />
      {orvya.isError && !orvya.data && <ErrorCard error={orvya.error} onRetry={orvya.refetch} />}
      {ods.on && odsign.isError && !odsign.data && (
        <ErrorCard error={odsign.error} onRetry={odsign.refetch} />
      )}
      <Table
        caption="Integrações do Orvya e do ODSign"
        columns={columns}
        rows={rows}
        rowKey={(r) => r.key}
        getRowLabel={(r) => r.name}
        loading={orvya.isPending || (ods.on && odsign.isPending)}
        empty={<EmptyState compact title="Nenhuma integração disponível" />}
      />
      <OdsKeyCard />
    </>
  );
}
