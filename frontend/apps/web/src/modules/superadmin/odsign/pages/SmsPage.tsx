import { useState } from 'react';
import { BackLink, Button, Icon, PageHeader, Tabs } from '@orvya/ui';
import { plural, relative, time } from '@/lib/format';
import { useUrlTab } from '../../kit';
import { useOdsPage } from '../client';
import { ChannelSetup, Failures, RunButton } from '../messages/shared';
import { SmsActions } from '../messages/SmsActions';
import { SmsConnection } from '../messages/SmsConnection';
import { SmsHistory, type SmsFilterKey } from '../messages/SmsHistory';
import { SmsOverview } from '../messages/SmsOverview';
import {
  providerBalance,
  providerState,
  SMS_TABS,
  type SmsPageProps,
  type SmsProvider,
} from '../messages/types';
import { odsPath } from '../paths';
import { OdsKpis, OdsLoad, useOdsFilters, type OdsKpiItem } from '../ui';

const HISTORY: readonly SmsFilterKey[] = ['q', 'status', 'action', 'provider'];
const FILTERS = ['q', 'status', 'action', 'provider', 'failure', 'period'] as const;
const SETUP_STEPS = [
  'No painel da SMS Mais, copie o token em Configurações › API; cole na aba Conexão, em SMS Mais, salve e teste (o teste traz o saldo).',
  'Cadastre a URL do webhook no painel da SMS Mais e ligue as mensagens.',
];

/** SMS do ODSign: códigos, convites e avisos de todas as contas, por uma conta só da plataforma. */
export default function SmsPage() {
  const { query } = useOdsFilters(FILTERS);
  const page = useOdsPage<SmsPageProps>('/sms', query);
  return (
    <>
      {!page.data && <PageHeader title="SMS" />}
      <OdsLoad query={page}>{(data) => <Sms data={data} refreshing={page.isPlaceholderData} />}</OdsLoad>
    </>
  );
}

function routeKpi(connected: boolean, usable: SmsProvider[]): Omit<OdsKpiItem, 'label'> {
  if (!connected) return { value: 'Não conectado', hint: 'conecte a SMS Mais' };
  if (!usable.length)
    return {
      value: 'Nenhum pronto',
      tone: 'warning',
      hint: 'ligue um provedor ou complete a configuração',
    };
  // Em pausa, o provedor vai para o fim da ordem: aparece quem está enviando de fato.
  const paused = usable.find((p) => p.paused);
  const sending = usable.find((p) => !p.paused) ?? usable[0];
  const rest = usable.filter((p) => p !== sending).map((p) => p.label);
  return {
    value: sending.label,
    tone: paused ? 'warning' : undefined,
    hint: paused?.paused
      ? `${paused.label} em pausa até ${time(paused.paused.until)}`
      : rest.length
        ? `reserva: ${rest.join(', ')}`
        : 'sem reserva',
  };
}
function balanceKpi(p: SmsProvider): OdsKpiItem {
  const label = `Saldo ${p.label}`;
  if (!p.has_key) return { label, value: '—', hint: 'não conectado' };
  const { sms, fetched_at } = p.snapshot;
  return {
    label,
    value: providerBalance(p),
    hint: fetched_at
      ? `${typeof sms === 'number' ? `cerca de ${sms.toLocaleString('pt-BR')} SMS · ` : ''}atualizado ${relative(fetched_at)}`
      : 'ainda não consultado',
  };
}

function Sms({ data, refreshing }: { data: SmsPageProps; refreshing: boolean }) {
  const { providers, actions, kpis } = data;
  const [tab, setTab] = useUrlTab(SMS_TABS, 'overview', FILTERS);
  const filters = useOdsFilters(FILTERS);
  const [focus, setFocus] = useState<string | null>(null);
  const connected = providers.some((p) => p.has_key);
  const usable = providers.filter((p) => p.configured && p.enabled);
  const configure = (key: string) => {
    setFocus(key);
    setTab('conexao');
  };
  const status = !connected
    ? ({ tone: 'neutral', label: 'Não conectado' } as const)
    : usable[0] && providerState(usable[0]).tone === 'success'
      ? ({ tone: 'success', label: 'Conectado' } as const)
      : ({ tone: 'warning', label: 'Com pendência' } as const);
  return (
    <>
      <PageHeader
        back={<BackLink to={odsPath.integrations()} label="Integrações" />}
        title="SMS"
        actions={
          connected && (
            <RunButton size="lg" path="/sms/atualizar">
              Atualizar saldos
            </RunButton>
          )
        }
      />
      {!connected && tab !== 'conexao' && (
        <ChannelSetup
          title="Conecte o SMS da plataforma"
          steps={SETUP_STEPS}
          actions={
            <div className="flex flex-wrap gap-2">
              {providers.map((p) => (
                <Button
                  key={p.key}
                  variant={p.position === 1 ? 'default' : 'outline'}
                  onClick={() => configure(p.key)}
                >
                  Configurar {p.label}
                </Button>
              ))}
            </div>
          }
        >
          O {data.appName} envia códigos de confirmação do celular e de recuperação de senha, convites e
          avisos de documento e os lembretes de cobrança pela SMS Mais, com uma única conta da plataforma.
        </ChannelSetup>
      )}
      <Tabs
        className="mb-5"
        ariaLabel="SMS"
        value={tab}
        onChange={(next) => {
          setFocus(null);
          setTab(next);
        }}
        items={[
          { key: 'overview', label: 'Visão geral', icon: <Icon name="th-large" /> },
          {
            key: 'actions',
            label: 'Mensagens',
            icon: <Icon name="comments" />,
            count: actions.filter((a) => a.ready).length,
          },
          {
            key: 'messages',
            label: 'Histórico',
            icon: <Icon name="history" />,
            count: kpis.uncertain || undefined,
          },
          {
            key: 'falhas',
            label: 'Envios com falha',
            icon: <Icon name="exclamation-triangle" />,
            count: kpis.failed || undefined,
          },
          { key: 'conexao', label: 'Conexão', icon: <Icon name="plug" />, status },
        ]}
      />
      {tab === 'overview' && (
        <>
          <OdsKpis
            label="SMS"
            items={[
              {
                label: providers.length > 1 ? 'Ordem de envio' : 'Provedor',
                ...routeKpi(connected, usable),
              },
              ...providers.map(balanceKpi),
              {
                label: 'SMS no mês',
                value: kpis.month_total.toLocaleString('pt-BR'),
                hint: kpis.month_total
                  ? [
                      plural(kpis.month_parts, 'parte', 'partes'),
                      `${Math.round((kpis.delivered / kpis.month_total) * 100)}% entregues`,
                      plural(kpis.failed, 'falha', 'falhas'),
                      kpis.fallback && `${kpis.fallback.toLocaleString('pt-BR')} pela reserva`,
                    ]
                      .filter(Boolean)
                      .join(' · ')
                  : 'nenhum envio neste mês',
                tone: kpis.failed || kpis.uncertain ? 'warning' : undefined,
                to: odsPath.sms({ tab: 'falhas', period: 'month' }),
              },
            ]}
          />
          <SmsOverview
            providers={providers}
            actions={actions}
            stripAccents={data.stripAccents}
            onTab={setTab}
            onConfigure={configure}
          />
        </>
      )}
      {tab === 'actions' && (
        <SmsActions
          actions={actions}
          variables={data.variables}
          examples={data.examples}
          stripAccents={data.stripAccents}
          providers={providers}
        />
      )}
      {tab === 'messages' && (
        <SmsHistory
          messages={data.messages}
          actions={actions}
          providers={providers}
          kpis={kpis}
          filters={
            Object.fromEntries(HISTORY.map((k) => [k, filters.values[k]])) as Record<SmsFilterKey, string>
          }
          refreshing={refreshing}
          onChange={filters.set}
        />
      )}
      {tab === 'falhas' && (
        <Failures
          rows={data.failures}
          filters={data.failureFilters}
          provider="provedor"
          refreshing={refreshing}
          onChange={filters.set}
        />
      )}
      {tab === 'conexao' && <SmsConnection providers={providers} focus={focus} />}
    </>
  );
}
