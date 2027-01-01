import { useState } from 'react';
import { BackLink, Button, Icon, PageHeader, Tabs } from '@orvya/ui';
import { AddButton } from '@/components/AddButton';
import { plural, relative } from '@/lib/format';
import { useUrlTab } from '../../kit';
import { useOds, useOdsPage } from '../client';
import { ChannelSetup, Failures, RunButton, useMessageAction } from '../messages/shared';
import { WA_TABS, type WaMarketingTemplate, type WaPageProps } from '../messages/types';
import { WaActions } from '../messages/WaActions';
import { WaConnection } from '../messages/WaConnection';
import { WaMarketing } from '../messages/WaMarketing';
import { WaOverview } from '../messages/WaOverview';
import { WaTemplateDrawer, WaTemplates, type TemplateEditing } from '../messages/WaTemplates';
import { odsPath } from '../paths';
import { OdsKpis, OdsLoad, useOdsConfirm, useOdsFilters, type OdsKpiItem } from '../ui';

const FILTERS = ['failure', 'period', 'campanhas', 'pessoas', 'tipo'] as const;
const SETUP_STEPS = [
  'No Meta for Developers, crie um app do tipo Empresa e adicione o produto WhatsApp.',
  'No Gerenciador de Negócios, crie um usuário do sistema, dê acesso ao app e à conta WhatsApp Business e gere um token permanente com whatsapp_business_management e whatsapp_business_messaging.',
  'Cole o token, o ID da conta WhatsApp Business e o ID do número na aba Conexão e teste a conexão. Pela tela da Meta, na mesma aba, o token é gerado sem copiar.',
];

/** WhatsApp do ODSign: um número da plataforma para todas as contas, pela Cloud API da Meta ou por QR Code. */
export default function WhatsappPage() {
  const { query } = useOdsFilters(FILTERS);
  const page = useOdsPage<WaPageProps>('/whatsapp', query);
  return (
    <>
      {!page.data && <PageHeader title="WhatsApp" />}
      <OdsLoad query={page}>{(data) => <Whatsapp data={data} refreshing={page.isPlaceholderData} />}</OdsLoad>
    </>
  );
}

function connectionKpi({ method, qr, connection: c }: WaPageProps): Omit<OdsKpiItem, 'label'> {
  if (method === 'qr') {
    if (qr.paused_until)
      return { value: 'Envios parados', tone: 'warning', hint: qr.pause_reason || 'limite do WhatsApp' };
    return qr.status === 'WORKING'
      ? { value: 'Conectado', hint: ['QR Code', qr.number].filter(Boolean).join(' · ') }
      : { value: qr.status_label, tone: 'danger', hint: 'QR Code: confira na aba Conexão' };
  }
  if (!c.configured) return { value: 'Não conectado', hint: 'configure na aba Conexão' };
  if (c.last_test_ok === false || c.snapshot.error)
    return {
      value: 'Com erro',
      tone: 'danger',
      hint: c.snapshot.error || c.last_error || 'falha no último teste',
    };
  return {
    value: 'Conectado',
    hint: c.snapshot.waba?.name
      ? `${c.snapshot.waba.name}${c.env ? ' · pela configuração do servidor' : ''}`
      : c.tested_at
        ? `testado ${relative(c.tested_at)}`
        : 'ainda sem teste',
  };
}

function Whatsapp({ data, refreshing }: { data: WaPageProps; refreshing: boolean }) {
  const { connection: c, kpis, method, qr, templates, actions, recommended } = data;
  const { canWrite } = useOds();
  const { run } = useMessageAction();
  const ask = useOdsConfirm();
  const [tab, setTab] = useUrlTab(WA_TABS, 'overview', FILTERS);
  const filters = useOdsFilters(FILTERS);
  const [editing, setEditing] = useState<TemplateEditing | null>(null);
  const missing = recommended.filter((r) => !r.exists);
  const numbers = c.snapshot.numbers ?? [];
  const sender = numbers.find((n) => n.id === c.phone_number_id);
  const connection = connectionKpi(data);
  const working = method === 'qr' ? qr.status === 'WORKING' && !qr.paused_until : !connection.tone;
  const connectionStatus =
    method === 'cloud' && !c.configured
      ? ({ tone: 'neutral', label: 'Não conectado' } as const)
      : working
        ? ({ tone: 'success', label: 'Conectado' } as const)
        : ({ tone: 'danger', label: 'Com problema' } as const);

  const createRecommended = async () => {
    if (!missing.length) return;
    const ok = await ask({
      title: 'Criar modelos recomendados?',
      details: recommended.map((r) => ({
        label: r.label,
        value: r.exists
          ? 'já existe'
          : r.category === 'AUTHENTICATION'
            ? 'autenticação'
            : r.category === 'FLOW'
              ? 'formulário, publicado na hora'
              : 'utilidade',
      })),
      body: [
        'Os que faltam vão para a análise da Meta (de minutos a 24 h) e cada ação já fica configurada com o seu. Elas começam a enviar quando a Meta aprovar. O formulário da assinatura pelo WhatsApp é publicado na hora e não muda depois.',
        'Com o modelo de código aprovado, a confirmação do celular passa a ser obrigatória para os usuários usarem o app (você pode desligar em Mensagens › Confirmação do celular).',
        'O envio não dá para desfazer; os modelos criados podem ser excluídos depois, um a um.',
      ],
      confirm: `Enviar ${plural(missing.length, 'item', 'itens')} à Meta`,
    });
    if (ok) await run('POST', '/whatsapp/modelos/recomendados');
  };
  /** O editor abre com o texto do modelo antigo e outro nome. */
  const recreate = (t: WaMarketingTemplate) => {
    const from = templates.find((x) => x.id === t.id);
    if (from) setEditing({ mode: 'create', source: { ...from, form: t.recreate }, category: 'MARKETING' });
  };
  const open = (mode: TemplateEditing['mode'], source: TemplateEditing['source'] = null) =>
    setEditing({ mode, source, category: 'UTILITY' });

  return (
    <>
      <PageHeader
        back={<BackLink to={odsPath.integrations()} label="Integrações" />}
        title="WhatsApp"
        actions={
          c.configured &&
          canWrite &&
          ['overview', 'templates', 'actions'].includes(tab) && (
            <>
              <RunButton size="lg" path="/whatsapp/sincronizar">
                Sincronizar
              </RunButton>
              <AddButton label="Adicionar modelo" onClick={() => open('create')} />
            </>
          )
        }
      />
      {!c.configured && method === 'cloud' && !qr.paired && tab !== 'conexao' && (
        <ChannelSetup
          title="Conecte o WhatsApp da plataforma"
          steps={SETUP_STEPS}
          actions={<Button onClick={() => setTab('conexao')}>Configurar a conexão</Button>}
        >
          Pela Cloud API da Meta, o {data.appName} envia códigos de verificação (celular, senha e assinatura),
          convites com o link pessoal, lembretes e avisos de documento, com um único número da plataforma.
        </ChannelSetup>
      )}
      <Tabs
        className="mb-5"
        ariaLabel="WhatsApp"
        value={tab}
        onChange={setTab}
        items={[
          { key: 'overview', label: 'Visão geral', icon: <Icon name="th-large" /> },
          {
            key: 'actions',
            label: 'Mensagens',
            icon: <Icon name="comments" />,
            count: actions.filter((a) => a.ready).length,
          },
          { key: 'templates', label: 'Modelos', icon: <Icon name="file-alt" />, count: kpis.templates },
          { key: 'marketing', label: 'Marketing', icon: <Icon name="bullhorn" /> },
          {
            key: 'falhas',
            label: 'Envios com falha',
            icon: <Icon name="exclamation-triangle" />,
            count: kpis.failed || undefined,
          },
          { key: 'conexao', label: 'Conexão', icon: <Icon name="plug" />, status: connectionStatus },
        ]}
      />
      {tab === 'overview' && (
        <>
          <OdsKpis
            label="WhatsApp"
            items={[
              { label: method === 'qr' ? 'Conexão (QR Code)' : 'Conexão com a Meta', ...connection },
              method === 'qr'
                ? {
                    label: 'Limites do número',
                    value: `${qr.settings.hourly_limit}/h · ${qr.settings.daily_limit}/dia`,
                    hint:
                      qr.limit_reached ||
                      `intervalo de ${qr.settings.min_interval} a ${qr.settings.min_interval * 2} s entre avisos`,
                    tone: qr.limit_reached ? 'warning' : undefined,
                  }
                : {
                    label: 'Números conectados',
                    value: numbers.length,
                    hint: sender
                      ? `envia por ${sender.display_phone_number ?? sender.id}`
                      : 'nenhum escolhido',
                  },
              {
                label: 'Modelos aprovados',
                value: `${kpis.approved} de ${kpis.templates}`,
                hint: kpis.pending ? `${kpis.pending} em análise na Meta` : 'nenhum em análise',
              },
              {
                label: 'Mensagens no mês',
                value: kpis.month_total.toLocaleString('pt-BR'),
                hint: kpis.month_total
                  ? `${Math.round((kpis.delivered / kpis.month_total) * 100)}% entregues · ${plural(kpis.failed, 'falha', 'falhas')}`
                  : 'nenhum envio neste mês',
                tone: kpis.failed ? 'warning' : undefined,
                to: odsPath.whatsapp({ tab: 'falhas', period: 'month' }),
              },
            ]}
          />
          <WaOverview
            connection={c}
            templates={templates}
            actions={actions}
            recommended={recommended}
            onTab={setTab}
            onRecommended={() => void createRecommended()}
          />
        </>
      )}
      {tab === 'actions' && (
        <WaActions
          actions={actions}
          templates={templates}
          variables={data.variables}
          method={method}
          sessionText={data.sessionText}
          onCreate={() => open('create')}
        />
      )}
      {tab === 'templates' && (
        <WaTemplates
          templates={templates}
          actions={actions}
          configured={c.configured}
          missing={missing.length}
          onOpen={open}
          onRecommended={() => void createRecommended()}
        />
      )}
      {tab === 'marketing' && (
        <WaMarketing
          marketing={data.marketing}
          kind={filters.values.tipo || 'all'}
          onKind={(kind) => filters.set({ tipo: kind === 'all' ? null : kind, campanhas: null })}
          onPage={(list, n) => filters.set({ [list]: n > 1 ? n : null })}
          onTemplate={() => setEditing({ mode: 'create', source: null, category: 'MARKETING' })}
          onRecreate={recreate}
        />
      )}
      {tab === 'falhas' && (
        <Failures
          rows={data.failures}
          filters={data.failureFilters}
          provider="Meta"
          refreshing={refreshing}
          onChange={filters.set}
        />
      )}
      {tab === 'conexao' && <WaConnection connection={c} qr={qr} method={method} />}
      {editing && (
        <WaTemplateDrawer
          editing={editing}
          variables={data.variables}
          languages={data.languages}
          linkBase={data.linkBase}
          appName={data.appName}
          onClose={() => setEditing(null)}
        />
      )}
    </>
  );
}
