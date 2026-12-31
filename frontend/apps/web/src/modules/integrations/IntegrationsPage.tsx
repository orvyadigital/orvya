import type { ReactNode } from 'react';
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  Button,
  EmptyState,
  Field,
  Icon,
  PageHeader,
  SecondarySidebar,
  Select,
  Skeleton,
  type StatusTone,
  type TabItem,
} from '@orvya/ui';
import { ErrorCard } from '@/components/ErrorCard';
import { usePerms } from '@/lib/auth';
import { useAccounts, type Account } from '@/modules/financial/api';
import { ChargeProviderSettings } from '@/modules/financial/charge-provider/ChargeProviderPage';
import { AdminLayout } from '@/modules/admin/AdminLayout';
import { useChatgptStatus } from '@/modules/captain/chatgpt/api';
import { ChatgptIcon } from '@/modules/captain/chatgpt/ChatgptIcon';
import { ChatgptSettings } from '@/modules/captain/chatgpt/ChatgptSettings';
import { DriveIcon } from '@/modules/drive/DriveIcon';
import { useDrive } from '@/modules/drive/DriveProvider';
import { DriveSettings } from '@/modules/drive/DriveSettings';
import { OdsignSettings } from '@/modules/odsign/OdsignSettingsPage';
import { useOdsignConnection, useOdsignEnabled } from '@/modules/odsign/api';
import { CalendarTab } from '@/modules/profile/ProfilePage';
import { useConnections, useWhatsAppEnabled } from '@/modules/whatsapp/api';
import { WhatsAppSettings } from '@/modules/whatsapp/WhatsAppSettings';

type Item = 'whatsapp' | 'odsign' | 'google-drive' | 'chatgpt' | 'cobrancas' | 'agenda';
type Status = { tone: StatusTone; label: string } | null;

/** Uma frase sobre a integração escolhida, acima das configurações dela. O nome já é o título da seção (SecondarySidebar). */
function Panel({ description, children }: { description: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-6">
      <p className="m-0 -mt-3 max-w-[960px] text-sm [overflow-wrap:anywhere] text-muted-foreground">
        {description}
      </p>
      {children}
    </div>
  );
}

const accountLabel = (a: Account) =>
  `${a.name}${a.chargeEnabled ? ' · credenciada' : a.chargeStatus === 'WEBHOOK_PENDING' ? ' · credenciamento pendente' : ''}${a.isActive ? '' : ' (inativa)'}`;

/**
 * Cobranças: o credenciamento é por conta financeira. Abre a credenciada (ou a pendente, ou a primeira ativa) e, com
 * mais de uma conta, a escolha fica na própria página (`?conta=`).
 */
function ChargesPanel() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const accounts = useAccounts();
  if (accounts.isLoading) return <Skeleton height={160} />;
  if (accounts.isError) return <ErrorCard error={accounts.error} onRetry={() => accounts.refetch()} />;
  const list = accounts.data ?? [];
  if (!list.length) {
    return (
      <EmptyState
        compact
        illustration="bank"
        title="Nenhuma conta financeira"
        description="O credenciamento é feito numa conta financeira."
        action={
          <Button onClick={() => navigate('/app/financial/settings')}>Cadastrar conta financeira</Button>
        }
      />
    );
  }
  const preferred =
    list.find((a) => a.chargeEnabled) ??
    list.find((a) => a.chargeStatus === 'WEBHOOK_PENDING') ??
    list.find((a) => a.isActive) ??
    list[0];
  const current = list.find((a) => a.id === params.get('conta')) ?? preferred;
  return (
    <>
      {list.length > 1 ? (
        <div className="w-full max-w-sm">
          <Field label="Conta financeira">
            <Select
              value={current.id}
              onChange={(e) =>
                setParams(
                  (p) => {
                    const next = new URLSearchParams(p);
                    next.set('conta', e.target.value);
                    return next;
                  },
                  { replace: true },
                )
              }
              options={list.map((a) => ({ value: a.id, label: accountLabel(a) }))}
            />
          </Field>
        </div>
      ) : (
        <p className="m-0 text-sm text-muted-foreground">
          Conta financeira: <span className="text-foreground">{current.name}</span>
        </p>
      )}
      <ChargeProviderSettings key={current.id} accountId={current.id} embedded />
    </>
  );
}

/**
 * Integrações (Configurações › Integrações): menu secundário com as integrações do escritório e as pessoais; cada item
 * abre direto as configurações dela (`/app/integrations/<item>`), com a situação de cada conexão ao lado do nome.
 */
export default function IntegrationsPage() {
  const { item } = useParams();
  const perms = usePerms();
  const canFinance = perms.can('financial.access');

  // Sem acesso ao financeiro o item de cobranças não aparece e a API recusaria (403): nem consulta as contas.
  const accounts = useAccounts(canFinance);
  // ODSign: conta de assinatura eletrônica do escritório (o módulo só existe com a funcionalidade ligada pela API).
  const odsignEnabled = useOdsignEnabled();
  const odsign = useOdsignConnection(odsignEnabled);

  // Google Drive: a conta de cada pessoa.
  const drive = useDrive();
  // ChatGPT: a conta de cada pessoa, que responde no lugar do Orvya IA.
  const chatgpt = useChatgptStatus().data;

  // WhatsApp do CRM: só administradores conectam números.
  const whatsappEnabled = useWhatsAppEnabled() && perms.can('admin.access');
  const numbers = useConnections(whatsappEnabled).data?.items.filter((c) => c.status !== 'DISCONNECTED');

  const credentialed = (accounts.data ?? []).some((a) => a.chargeEnabled);
  const pending = (accounts.data ?? []).some((a) => !a.chargeEnabled && a.chargeStatus === 'WEBHOOK_PENDING');
  const status: Record<Item, Status> = {
    whatsapp: !numbers?.length
      ? null
      : numbers.some((c) => c.status === 'RECONNECT_REQUIRED')
        ? { tone: 'danger', label: 'Reconexão necessária' }
        : { tone: 'success', label: 'Conectado' },
    odsign: !odsign.data?.status
      ? null
      : odsign.data.status === 'ACTIVE'
        ? { tone: 'success', label: 'Conectada' }
        : odsign.data.status === 'ACCOUNT_INACTIVE'
          ? { tone: 'warning', label: 'Conta parada no ODSign' }
          : { tone: 'danger', label: odsign.data.statusLabel ?? 'Reconexão necessária' },
    'google-drive': drive.status?.connected
      ? { tone: 'success', label: 'Conectado' }
      : drive.status?.email
        ? { tone: 'danger', label: 'Reconexão necessária' }
        : null,
    chatgpt: chatgpt?.connected
      ? { tone: 'success', label: 'Conectado' }
      : chatgpt?.email
        ? { tone: 'danger', label: 'Reconexão necessária' }
        : null,
    cobrancas: credentialed
      ? { tone: 'success', label: 'Conta credenciada' }
      : pending
        ? { tone: 'warning', label: 'Credenciamento pendente' }
        : null,
    agenda: null,
  };
  // A situação de cada conexão ao lado do nome: a mesma bolinha das abas (`status`), com o texto para leitores de tela.
  const items: TabItem<Item>[] = [
    {
      key: 'whatsapp',
      label: 'WhatsApp',
      icon: <Icon name="whatsapp" />,
      hidden: !whatsappEnabled,
      status: status.whatsapp,
    },
    {
      key: 'odsign',
      label: 'ODSign',
      icon: <Icon name="file-signature" />,
      hidden: !odsignEnabled,
      status: status.odsign,
    },
    {
      key: 'google-drive',
      label: 'Google Drive',
      icon: <DriveIcon />,
      hidden: !drive.enabled,
      status: status['google-drive'],
    },
    {
      key: 'chatgpt',
      label: 'ChatGPT',
      icon: <ChatgptIcon />,
      hidden: !chatgpt?.enabled,
      status: status.chatgpt,
    },
    {
      key: 'cobrancas',
      label: 'Cobranças',
      icon: <Icon name="hand-holding-usd" />,
      hidden: !canFinance,
      status: status.cobrancas,
    },
    { key: 'agenda', label: 'Agenda', icon: <Icon name="calendar-alt" /> },
  ];
  const visible = items.filter((entry) => !entry.hidden);
  const active = visible.find((entry) => entry.key === item)?.key ?? visible[0].key;
  // A Conta Google fica só em Meu perfil › Identificação (22/12/2026): o endereço antigo leva para lá.
  if (item === 'google') return <Navigate to="/app/profile/identification" replace />;

  return (
    <AdminLayout active="integrations">
      {/* Em Configurações o menu já nomeia a página; quem não o vê (sem acesso às configurações) fica com o título. */}
      {!perms.can('admin.access') && <PageHeader title="Integrações" />}
      <SecondarySidebar<Item>
        ariaLabel="Integrações"
        items={items}
        value={active}
        renderLink={(entry, props, content) => (
          <Link to={`/app/integrations/${entry.key}`} {...props}>
            {content}
          </Link>
        )}
      >
        {active === 'whatsapp' && (
          <Panel description="Os clientes conversam pelo WhatsApp e a equipe responde no CRM.">
            <WhatsAppSettings />
          </Panel>
        )}
        {active === 'odsign' && (
          <Panel description="Assinatura eletrônica dos documentos do escritório.">
            <OdsignSettings />
          </Panel>
        )}
        {active === 'google-drive' && (
          <Panel description="Seus arquivos do Google Drive em todo o Orvya. Cada pessoa conecta a própria conta.">
            <DriveSettings />
          </Panel>
        )}
        {active === 'chatgpt' && (
          <Panel description="Use a sua assinatura do ChatGPT no lugar do Orvya IA. Cada pessoa conecta a própria conta.">
            <ChatgptSettings />
          </Panel>
        )}
        {active === 'cobrancas' && (
          <Panel description="Boletos e Pix dos clientes, pelo Asaas ou pelo Efí Bank.">
            <ChargesPanel />
          </Panel>
        )}
        {active === 'agenda' && (
          <Panel description="Eventos, audiências e prazos. As tarefas não entram.">
            <CalendarTab />
          </Panel>
        )}
        <p className="m-0 flex items-center gap-2 text-sm text-muted-foreground">
          <Icon name="question-circle" size="sm" aria-hidden />
          <span>
            Precisa de ajuda com alguma integração? <Link to="/app/support">Acesse o Suporte</Link>.
          </span>
        </p>
      </SecondarySidebar>
    </AdminLayout>
  );
}
