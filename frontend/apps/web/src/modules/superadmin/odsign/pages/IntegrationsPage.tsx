import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { PageHeader, type MenuItem } from '@orvya/ui';
import { dateTime, relative } from '@/lib/format';
import { EntityCard, ENTITY_CARD_GRID } from '../../kit';
import { useOds, useOdsPage } from '../client';
import { odsPath } from '../paths';
import { OdsBadge, OdsLoad } from '../ui';
import { channelPage, integrationItems, type IntegrationItem } from '../integrations/catalog';
import { IntegrationDetail } from '../integrations/IntegrationDetail';
import { OAuthClients } from '../integrations/OAuthClients';
import { useIntegrationActions } from '../integrations/useIntegrationActions';
import type { IntegrationsProps } from '../integrations/types';

/** Integrações do ODSign: a visão geral e, com `?tab=`, a página de uma delas. */
export default function IntegrationsPage() {
  const [params] = useSearchParams();
  const tab = params.get('tab') ?? '';
  const channel = channelPage(tab);
  const q = useOdsPage<IntegrationsProps>('/integracoes', undefined, { enabled: !channel });
  if (channel) return <Navigate to={odsPath[channel]({ tab: 'conexao' })} replace />;
  return (
    <OdsLoad query={q}>
      {(p) => {
        const items = integrationItems(p);
        const current = items.find((x) => x.type === tab);
        return current ? (
          <IntegrationDetail key={current.type} item={current} p={p} refetch={q.refetch} />
        ) : (
          <Overview items={items} p={p} refetch={q.refetch} />
        );
      }}
    </OdsLoad>
  );
}

function Overview({
  items,
  p,
  refetch,
}: {
  items: IntegrationItem[];
  p: IntegrationsProps;
  refetch: () => Promise<unknown>;
}) {
  const { canWrite } = useOds();
  const navigate = useNavigate();
  const { pending, test, toggle } = useIntegrationActions(p.envFallback, refetch);
  const menu = (x: IntegrationItem): MenuItem[] => [
    { label: x.page ? 'Configurar no canal' : 'Configurar', onClick: () => navigate(x.to) },
    { label: 'Testar conexão', hidden: !canWrite, disabled: pending, onClick: () => void test(x.type) },
    { separator: true, hidden: !canWrite },
    {
      label: x.i.active ? 'Desligar' : 'Ligar',
      danger: x.i.active,
      hidden: !canWrite,
      disabled: pending,
      onClick: () => void toggle(x),
    },
  ];
  return (
    <>
      <PageHeader title="Integrações" subtitle="Serviços externos usados pelo ODSign." />
      <ul aria-label="Integrações" className={`${ENTITY_CARD_GRID} m-0 list-none p-0`}>
        {items.map((x) => (
          <li key={x.type} className="min-w-0">
            <EntityCard
              title={x.name}
              icon={x.icon}
              iconActive={x.i.active || !!p.envFallback[x.type]}
              description={x.description}
              to={x.to}
              menu={menu(x)}
              status={
                <>
                  <OdsBadge tone={x.situation.tone}>{x.situation.label}</OdsBadge>
                  {x.situation.tone === 'danger' && (
                    <span className="min-w-0 truncate text-xs text-destructive" title={x.situation.detail}>
                      {x.situation.detail}
                    </span>
                  )}
                </>
              }
              facts={[
                {
                  label: 'Fonte',
                  value: x.i.active ? 'Painel' : p.envFallback[x.type] ? 'Servidor' : '—',
                },
                {
                  label: 'Último teste',
                  value: x.i.last_tested_at ? (
                    <span title={dateTime(x.i.last_tested_at)}>{relative(x.i.last_tested_at)}</span>
                  ) : (
                    'Nunca testada'
                  ),
                },
              ]}
            />
          </li>
        ))}
      </ul>
      <p className="mt-3 mb-0 text-xs text-muted-foreground">
        As credenciais ficam cifradas e aparecem mascaradas. Ligadas aqui, valem no lugar da configuração do
        servidor.
      </p>
      <OAuthClients clients={p.oauthClients} />
    </>
  );
}
