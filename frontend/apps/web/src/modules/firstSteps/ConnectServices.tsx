import { lazy, Suspense, useId, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Badge, Button, CircleIconButton, Icon, Panel } from '@orvya/ui';
import { cn } from '@orvya/ui/lib/utils';
import { BrandIcon } from '@/components/BrandIcon';
import { usePerms } from '@/lib/auth';
import { useDrive, useDrives, type Drive } from '@/modules/drive/DriveProvider';
import { useAccounts } from '@/modules/financial/api';
import type { ChargeProviderKey } from '@/modules/financial/charge-provider/api';
import { integrationHref, type IntegrationKey } from '@/modules/integrations/catalog';
import { useConnections, useWhatsAppEnabled, type ConnectionMode } from '@/modules/whatsapp/api';
import { useFirstStepsAvailable, useHiddenPiece } from './api';
import { CHARGE_PROVIDERS, GROUPS, SERVICES, STEPS_SURFACE, WHATSAPP_MODES } from './steps';

const WhatsAppConnectHost = lazy(() => import('./WhatsAppConnectHost'));
const ChargeConnectModal = lazy(() =>
  import('@/modules/financial/charge-provider/ChargeConnectModal').then((m) => ({
    default: m.ChargeConnectModal,
  })),
);

/** Um assunto: o título e uma linha para cada forma de conectar. */
function ServiceCard({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <Panel as="article" aria-labelledby={id} className="flex h-full flex-col rounded-2xl p-3">
      <h3 id={id} className="m-0 text-sm font-medium">
        {title}
      </h3>
      <ul className="m-0 mt-2 flex list-none flex-col gap-1.5 p-0">{children}</ul>
    </Panel>
  );
}

/**
 * O logo com o tamanho da linha: dentro de um botão, os ícones seguiriam a escala dele. Sem conexão (`off`), em cinza e
 * apagado; a cor volta no hover e no foco, porque a linha continua clicável.
 */
const Label = ({ logo, name, off }: { logo: ReactNode; name: string; off: boolean }) => (
  <>
    <span
      aria-hidden
      className={cn(
        'grid shrink-0 place-items-center [&_:is(svg,img)]:size-4!',
        off &&
          'opacity-60 grayscale transition-[filter,opacity] group-hover/service:opacity-100 group-hover/service:grayscale-0 group-focus-visible/service:opacity-100 group-focus-visible/service:grayscale-0',
      )}
    >
      {logo}
    </span>
    <span className="min-w-0 truncate">{name}</span>
  </>
);

/**
 * O logo e o nome são o link que conecta, sem botão (31/12/2026, pedido do dono): `onConnect` abre a janela da conexão.
 * Conectado, fica colorido, sem outro ícone, e abre a página; sem conexão, tem aparência de
 * desativado (01/01/2027, pedido do dono).
 */
function ServiceRow({
  logo,
  name,
  label,
  page,
  connected,
  reconnect,
  onConnect,
  loading,
  blocked,
}: {
  logo: ReactNode;
  name: string;
  /** O nome acessível, com a ação inteira. */
  label: string;
  page: IntegrationKey;
  connected: boolean;
  /** A conexão caiu: volta pela página dela. */
  reconnect?: boolean;
  onConnect: () => void;
  loading?: boolean;
  /** Por que não dá para conectar agora. */
  blocked?: string;
}) {
  const className = cn(
    'group/service min-w-0 gap-2 no-underline hover:underline pointer-coarse:min-h-11',
    connected ? 'text-secondary-foreground' : 'text-muted-foreground hover:text-secondary-foreground',
  );
  return (
    <li className="flex min-h-7 items-center justify-between gap-2 text-sm">
      {connected || reconnect ? (
        <Button asChild variant="link" size="inline" className={className}>
          <Link to={integrationHref(page)} aria-label={connected ? `${name}, conectado` : label}>
            <Label logo={logo} name={name} off={!connected} />
          </Link>
        </Button>
      ) : (
        <Button
          variant="link"
          size="inline"
          className={className}
          aria-label={label}
          loading={loading}
          disabled={!!blocked}
          title={blocked}
          onClick={onConnect}
        >
          <Label logo={logo} name={name} off={!connected} />
        </Button>
      )}
      {!connected && reconnect && (
        <Badge status tone="danger">
          Reconectar
        </Badge>
      )}
    </li>
  );
}

function CloudRow({ drive: { service, status, connect, connecting } }: { drive: Drive }) {
  const { key, name, Icon: Logo } = service;
  return (
    <ServiceRow
      logo={<Logo size={16} />}
      name={name}
      label={`Conectar com o ${name}`}
      page={key}
      connected={!!status?.connected}
      loading={connecting}
      onConnect={() => void connect()}
    />
  );
}

function WhatsAppCard({ overview }: { overview: NonNullable<ReturnType<typeof useConnections>['data']> }) {
  const [mode, setMode] = useState<ConnectionMode | null>(null);
  const { limit, used, signup, qr, items } = overview;
  const blocked = (key: ConnectionMode) => {
    if (used >= limit)
      return limit ? 'O limite de números do plano foi atingido' : 'O plano não inclui números de WhatsApp';
    return key === 'QR' || signup ? undefined : 'A conexão oficial ainda não está disponível';
  };
  return (
    <ServiceCard title={SERVICES.whatsapp}>
      {WHATSAPP_MODES.filter(({ key }) => key !== 'QR' || qr).map(({ key, name, logo }) => {
        const number = items.find((item) => item.mode === key && item.status !== 'DISCONNECTED');
        return (
          <ServiceRow
            key={key}
            logo={<BrandIcon file={logo} size={16} />}
            name={name}
            label={`${number ? 'Reconectar' : 'Conectar'} o ${name}`}
            page="whatsapp"
            connected={number?.status === 'ACTIVE'}
            reconnect={!!number}
            blocked={blocked(key)}
            onConnect={() => setMode(key)}
          />
        );
      })}
      {mode && (
        <Suspense fallback={null}>
          <WhatsAppConnectHost mode={mode} signup={signup} onClose={() => setMode(null)} />
        </Suspense>
      )}
    </ServiceCard>
  );
}

function ChargesCard({ charging }: { charging: string[] }) {
  const [provider, setProvider] = useState<ChargeProviderKey | null>(null);
  return (
    <ServiceCard title={SERVICES.charges}>
      {CHARGE_PROVIDERS.map(({ key, provider: own, name, logo }) => (
        <ServiceRow
          key={key}
          logo={<BrandIcon file={logo} size={16} className="rounded-[3px]" />}
          name={name}
          page={key}
          label={`Conectar com o ${name}`}
          connected={charging.includes(own)}
          onConnect={() => setProvider(own)}
        />
      ))}
      {provider && (
        <Suspense fallback={null}>
          <ChargeConnectModal provider={provider} onClose={() => setProvider(null)} />
        </Suspense>
      )}
    </ServiceCard>
  );
}

/** O que a pessoa pode conectar e se falta algum assunto: basta uma forma de cada um. */
function useServices() {
  const perms = usePerms();
  const drives = useDrives();
  // Só depois de saber a situação das quatro: senão o bloco piscaria para quem já conectou uma delas.
  const drivesLoading = [
    useDrive('google-drive').loading,
    useDrive('onedrive').loading,
    useDrive('dropbox').loading,
    useDrive('box').loading,
  ].some(Boolean);
  // Sem a permissão, a API recusaria: nem consulta.
  const canWhatsApp = useWhatsAppEnabled() && perms.can('admin.access');
  const canCharge = perms.can('financial.access') && perms.feature('financial');
  const whatsapp = useConnections(canWhatsApp);
  const accounts = useAccounts(canCharge);
  const numbers = canWhatsApp ? whatsapp.data : undefined;
  const charging = canCharge
    ? accounts.data?.filter((a) => a.chargeEnabled).map((a) => a.chargeProvider ?? 'ASAAS')
    : undefined;
  const missing = [
    drives.length > 0 && !drives.some((drive) => drive.status?.connected),
    !!numbers && !numbers.items.some((item) => item.status === 'ACTIVE'),
    !!charging && !charging.length,
  ].some(Boolean);
  return {
    drives,
    numbers,
    charging,
    missing,
    loading: drivesLoading || whatsapp.isLoading || accounts.isLoading,
  };
}

/**
 * Conecte o que você já usa: a nuvem, o WhatsApp e as cobranças, um card para cada assunto (31/12/2026, pedido do dono), na
 * superfície do cartão do menu lateral. É o mesmo bloco em Primeiros passos e no Início, onde ele pode ser ocultado
 * (`onClose`).
 */
function ServicesBlock({
  services: { drives, numbers, charging },
  onClose,
}: {
  services: ReturnType<typeof useServices>;
  onClose?: () => void;
}) {
  const title = useId();
  if (!drives.length && !numbers && !charging) return null;
  return (
    <section aria-labelledby={title} className={cn(STEPS_SURFACE, 'min-w-0 px-4 pt-3 pb-4')}>
      <div className="mb-2 flex items-center justify-between gap-3">
        <h2 id={title} className="m-0 text-lg font-semibold text-foreground">
          {GROUPS.connect}
        </h2>
        {onClose && (
          <CircleIconButton label="Ocultar" plain className="-my-2" onClick={onClose}>
            <Icon name="times" aria-hidden />
          </CircleIconButton>
        )}
      </div>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,15rem),1fr))] gap-3">
        {drives.length > 0 && (
          <ServiceCard title={SERVICES.cloud}>
            {drives.map((drive) => (
              <CloudRow key={drive.service.key} drive={drive} />
            ))}
          </ServiceCard>
        )}
        {numbers && <WhatsAppCard overview={numbers} />}
        {charging && <ChargesCard charging={charging} />}
      </div>
    </section>
  );
}

/** Na página dos Primeiros passos: sempre à vista, com o que já está conectado. */
export function ConnectServices() {
  const services = useServices();
  return services.loading ? null : <ServicesBlock services={services} />;
}

/**
 * No Início, no topo da coluna principal: enquanto falta conectar algum dos assuntos, ou até a pessoa ocultá-lo. O que se
 * completa com a página aberta continua à vista até ela sair, com o "Conectado" e a configuração do número.
 */
export function HomeConnectServices() {
  const available = useFirstStepsAvailable();
  const services = useServices();
  const [hidden, hide] = useHiddenPiece('connect_cloud');
  const [seen, setSeen] = useState(false);
  const shows = available && !hidden && !services.loading && (seen || services.missing);
  if (shows && !seen) setSeen(true);
  return shows ? <ServicesBlock services={services} onClose={() => hide(true)} /> : null;
}
