import type { ReactNode } from 'react';
import { Link, Navigate, useParams } from 'react-router-dom';
import { BackLink, Badge, Icon, PageHeader, Panel, Skeleton } from '@orvya/ui';
import { cn } from '@orvya/ui/lib/utils';
import { usePerms } from '@/lib/auth';
import { AdminLayout } from '@/modules/admin/AdminLayout';
import { useCaptainStatus } from '@/modules/captain/api';
import { useChatgptStatus } from '@/modules/captain/chatgpt/api';
import { ChatgptSettings } from '@/modules/captain/chatgpt/ChatgptSettings';
import { useClaudeConnection } from '@/modules/captain/claude/api';
import { ClaudeSettings } from '@/modules/captain/claude/ClaudeSettings';
import type { ConnectionState } from '@/modules/connections/PersonalAccountCard';
import { useDrive } from '@/modules/drive/DriveProvider';
import { DriveSettings } from '@/modules/drive/DriveSettings';
import type { DriveKey } from '@/modules/drive/formats';
import { DRIVE_SERVICES } from '@/modules/drive/services';
import { useAccounts } from '@/modules/financial/api';
import { OdsignSettings } from '@/modules/odsign/OdsignSettingsPage';
import { useOdsignConnection, useOdsignEnabled } from '@/modules/odsign/api';
import { CalendarSettings } from '@/modules/profile/calendars';
import { useConnections, useWhatsAppEnabled } from '@/modules/whatsapp/api';
import { WhatsAppSettings } from '@/modules/whatsapp/WhatsAppSettings';
import { ChargesPanel, accountProvider } from './ChargesPanel';
import {
  INTEGRATIONS_PATH,
  integrationHref,
  useIntegrations,
  type Integration,
  type IntegrationKey,
} from './catalog';
import { useIntegrationConnect } from './useIntegrationConnect';

type Status = { tone: 'success' | 'warning' | 'danger'; label: string } | null;

const SETTINGS: Record<IntegrationKey, ReactNode> = {
  whatsapp: <WhatsAppSettings />,
  odsign: <OdsignSettings />,
  'google-drive': <DriveSettings service="google-drive" />,
  onedrive: <DriveSettings service="onedrive" />,
  dropbox: <DriveSettings service="dropbox" />,
  box: <DriveSettings service="box" />,
  claude: <ClaudeSettings />,
  chatgpt: <ChatgptSettings />,
  asaas: <ChargesPanel provider="ASAAS" />,
  efi: <ChargesPanel provider="EFI" />,
  'google-agenda': <CalendarSettings calendar="google-agenda" />,
  'apple-calendar': <CalendarSettings calendar="apple-calendar" />,
  outlook: <CalendarSettings calendar="outlook" />,
};

/** Situação de cada conexão. Sem conexão (ou enquanto carrega), nenhuma. Na página de uma, só a dela é consultada. */
function useIntegrationStatus(only?: string): Record<IntegrationKey, Status> {
  const perms = usePerms();
  const wanted = (...keys: IntegrationKey[]) => !only || keys.some((key) => key === only);
  // Sem acesso ao financeiro ou às configurações, a API recusaria (403): nem consulta.
  const accounts = useAccounts(wanted('asaas', 'efi') && perms.can('financial.access')).data ?? [];
  const whatsapp = useWhatsAppEnabled();
  const numbers = useConnections(
    wanted('whatsapp') && whatsapp && perms.can('admin.access'),
  ).data?.items.filter((c) => c.status !== 'DISCONNECTED');
  const odsignEnabled = useOdsignEnabled();
  const odsign = useOdsignConnection(wanted('odsign') && odsignEnabled).data;
  const drive = useDrive('google-drive').status;
  const onedrive = useDrive('onedrive').status;
  const dropbox = useDrive('dropbox').status;
  const box = useDrive('box').status;
  const captain = useCaptainStatus().data;
  const claude = useClaudeConnection(wanted('claude') && !!captain?.available).data;
  const chatgpt = useChatgptStatus(wanted('chatgpt') && !!captain?.chatgptEnabled).data;

  const account = (state?: ConnectionState | null): Status =>
    state?.connected
      ? { tone: 'success', label: 'Conectado' }
      : state?.status
        ? { tone: 'danger', label: 'Reconexão necessária' }
        : null;
  const charges = (provider: string): Status => {
    const own = accounts.filter(
      (a) => (a.chargeEnabled || a.chargeStatus === 'WEBHOOK_PENDING') && accountProvider(a) === provider,
    );
    if (!own.length) return null;
    if (own.some((a) => a.chargeStatus === 'ERROR')) return { tone: 'danger', label: 'Erro na integração' };
    return own.some((a) => a.chargeStatus === 'WEBHOOK_PENDING')
      ? { tone: 'warning', label: 'Credenciamento pendente' }
      : { tone: 'success', label: 'Conta credenciada' };
  };
  return {
    whatsapp: !numbers?.length
      ? null
      : numbers.some((c) => c.status === 'RECONNECT_REQUIRED')
        ? { tone: 'danger', label: 'Reconexão necessária' }
        : { tone: 'success', label: 'Conectado' },
    odsign: !odsign?.status
      ? null
      : odsign.status === 'ACTIVE'
        ? { tone: 'success', label: 'Conectada' }
        : odsign.status === 'ACCOUNT_INACTIVE'
          ? { tone: 'warning', label: 'Conta parada no ODSign' }
          : { tone: 'danger', label: odsign.statusLabel ?? 'Reconexão necessária' },
    'google-drive': account(drive),
    onedrive: account(onedrive),
    dropbox: account(dropbox),
    box: account(box),
    claude: account(claude),
    chatgpt: account(chatgpt),
    asaas: charges('ASAAS'),
    efi: charges('EFI'),
    // O link da agenda só é lido pelo calendário: não há conexão para acompanhar.
    'google-agenda': null,
    'apple-calendar': null,
    outlook: null,
  };
}

/** O logo, sem quadro em volta, o mesmo no card e no título da página da integração. */
const Mark = ({ children }: { children: ReactNode }) => (
  <span
    aria-hidden
    className="grid shrink-0 place-items-center text-primary [&_:is(svg,[data-symbol])]:size-6"
  >
    {children}
  </span>
);

/**
 * O card inteiro é clicável: sem conexão, abre a janela que conecta (`onConnect`, 01/01/2027, pedido do dono); conectada ou
 * pedindo atenção, a página da integração. O título fica ao lado do logo (31/12/2026, pedido do dono). Conectada: borda e conector no
 * verde brilhante, o mesmo do número de WhatsApp conectado, sem selo, e fundo verde bem claro, mais forte no hover; a situação
 * segue para os leitores de tela. Sem conexão: conector riscado em cinza claro. O que pede atenção continua escrito, no lugar
 * do conector, e, sem espaço na linha, desce. Nos dois casos, hover cinza claro.
 */
function IntegrationCard({
  item,
  status,
  onConnect,
}: {
  item: Integration;
  status: Status;
  onConnect?: () => void;
}) {
  const target = 'text-foreground no-underline outline-none after:absolute after:inset-0 after:rounded-2xl';
  const connected = status?.tone === 'success';
  return (
    <Panel
      as="article"
      className={cn(
        'relative flex h-full flex-col gap-3 rounded-2xl p-4 transition-colors has-[:is(a,button):focus-visible]:ring-2 has-[:is(a,button):focus-visible]:ring-ring',
        connected ? 'border-whatsapp bg-success-soft/40 hover:bg-success-soft' : 'hover:bg-muted',
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <div className="flex min-w-0 items-center gap-3">
          <Mark>{item.icon}</Mark>
          <h3 className="m-0 min-w-0 text-base font-medium">
            {!status && onConnect ? (
              <button
                type="button"
                aria-haspopup="dialog"
                onClick={onConnect}
                className={cn('cursor-pointer border-0 bg-transparent p-0 text-left font-[inherit]', target)}
              >
                {item.label}
              </button>
            ) : (
              <Link to={integrationHref(item.key)} className={target}>
                {item.label}
              </Link>
            )}
          </h3>
        </div>
        {connected ? (
          <>
            <span className="sr-only">{status?.label}</span>
            <Icon name="plug" size="lg" className="shrink-0 text-whatsapp" />
          </>
        ) : status ? (
          <Badge status tone={status.tone}>
            {status.label}
          </Badge>
        ) : (
          <Icon name="plug-slash" size="lg" className="shrink-0 text-neutral-400 dark:text-neutral-600" />
        )}
      </div>
      <p className="m-0 text-sm text-muted-foreground">{item.description}</p>
    </Panel>
  );
}

/** Os cards, quatro por linha (31/12/2026, pedido do dono), pela largura que sobra ao lado dos menus, e não pela da tela. */
function IntegrationCards({
  items,
  status,
}: {
  items: Integration[];
  status: Record<IntegrationKey, Status>;
}) {
  const { connect, dialogs } = useIntegrationConnect();
  return (
    <div className="@container/cards">
      <ul
        aria-label="Integrações"
        className="m-0 grid list-none gap-4 p-0 @md/cards:grid-cols-2 @2xl/cards:grid-cols-3 @4xl/cards:grid-cols-4"
      >
        {items.map((entry) => (
          <li key={entry.key} className="min-w-0">
            <IntegrationCard item={entry} status={status[entry.key]} onConnect={connect[entry.key]} />
          </li>
        ))}
      </ul>
      {dialogs}
    </div>
  );
}

/**
 * Integrações (Configurações › Integrações): uma página com um card por integração (31/12/2026, pedido do dono; antes,
 * subitens do menu). O card abre as configurações dela (`/app/integrations/<item>`), com a volta para os cards.
 */
export default function IntegrationsPage() {
  const { item } = useParams();
  const admin = usePerms().can('admin.access');
  const items = useIntegrations();
  const status = useIntegrationStatus(item);
  const driveItem = DRIVE_SERVICES[item as DriveKey]?.key as DriveKey | undefined;
  const driveLoading = useDrive(driveItem ?? 'google-drive').loading;
  const captainLoading = useCaptainStatus().isLoading;
  // A Conta Google fica só em Meu perfil › Identificação (22/12/2026): o endereço antigo leva para lá.
  if (item === 'google') return <Navigate to="/app/profile/identification" replace />;

  const current = items.find((entry) => entry.key === item);
  // Ao voltar da conexão, a página pode abrir antes de o app saber que a integração está ligada.
  const waiting =
    (driveItem && driveLoading) || ((item === 'claude' || item === 'chatgpt') && captainLoading);
  if (item && !current && !waiting) return <Navigate to={INTEGRATIONS_PATH} replace />;

  return (
    <AdminLayout active="integrations" heading={!item}>
      {item ? (
        <>
          <BackLink to={INTEGRATIONS_PATH} label="Integrações" />
          {current ? (
            <>
              <div className="mb-6 flex items-center gap-3">
                <Mark>{current.icon}</Mark>
                <div className="min-w-0 flex-1">
                  <h2 className="section-page-title">{current.label}</h2>
                  <p className="m-0 text-sm text-muted-foreground">{current.description}</p>
                </div>
                {status[current.key] && (
                  <Badge status tone={status[current.key]!.tone}>
                    {status[current.key]!.label}
                  </Badge>
                )}
              </div>
              <div className="flex min-w-0 flex-col gap-4">{SETTINGS[current.key]}</div>
            </>
          ) : (
            <Skeleton height={160} />
          )}
        </>
      ) : (
        <>
          {/* Em Configurações a moldura já traz o título; quem não a vê (sem acesso às configurações) fica com este. */}
          {!admin && <PageHeader title="Integrações" />}
          <IntegrationCards items={items} status={status} />
        </>
      )}
      <p className="mt-6 mb-0 flex items-center gap-2 text-sm text-muted-foreground">
        <Icon name="question-circle" size="sm" aria-hidden />
        <span>
          Precisa de ajuda com alguma integração? <Link to="/app/support">Acesse o Suporte</Link>.
        </span>
      </p>
    </AdminLayout>
  );
}
