import { lazy, Suspense, useId, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Button, CircleIconButton, Icon, Panel } from '@orvya/ui';
import { cn } from '@orvya/ui/lib/utils';
import { BrandIcon } from '@/components/BrandIcon';
import { usePerms } from '@/lib/auth';
import { useDrive, useDrives, type Drive } from '@/modules/drive/DriveProvider';
import { useAccounts } from '@/modules/financial/api';
import { integrationHref, type IntegrationKey } from '@/modules/integrations/catalog';
import { useConnections, useWhatsAppEnabled, type ConnectionMode } from '@/modules/whatsapp/api';
import { useFirstStepsAvailable, useHiddenPiece } from './api';
import { CHARGE_PROVIDERS, GROUPS, SERVICES, STEPS_SURFACE, WHATSAPP_MODES } from './steps';

const WhatsAppConnectHost = lazy(() => import('./WhatsAppConnectHost'));

/** Um assunto: o título, a frase e uma linha para cada forma de conectar. */
function ServiceCard({ title, text, children }: { title: string; text: string; children: ReactNode }) {
  const id = useId();
  return (
    <Panel as="article" aria-labelledby={id} className="flex h-full flex-col rounded-2xl p-3">
      <h3 id={id} className="m-0 text-sm font-medium">
        {title}
      </h3>
      <p className="m-0 text-xs text-muted-foreground">{text}</p>
      <ul className="m-0 mt-2 flex list-none flex-col gap-1.5 p-0">{children}</ul>
    </Panel>
  );
}

/** O logo, o nome e, à direita, o Conectar; conectado, o conector verde de Integrações, e o nome abre a página dele. */
function ServiceRow({
  logo,
  name,
  page,
  connected,
  action,
}: {
  logo: ReactNode;
  name: string;
  page: IntegrationKey;
  connected: boolean;
  action: ReactNode;
}) {
  return (
    <li className="flex min-h-(--control-h-sm) items-center gap-2 text-sm">
      {logo}
      <span className="min-w-0 flex-1 truncate" title={name}>
        {connected ? (
          <Link to={integrationHref(page)} className="text-foreground">
            {name}
          </Link>
        ) : (
          name
        )}
      </span>
      {connected ? (
        <>
          <span className="sr-only">Conectado</span>
          <Icon name="plug" aria-hidden className="shrink-0 text-whatsapp" />
        </>
      ) : (
        action
      )}
    </li>
  );
}

function CloudRow({ drive: { service, status, connect, connecting } }: { drive: Drive }) {
  const { key, name, Icon: Logo } = service;
  return (
    <ServiceRow
      logo={<Logo size={20} />}
      name={name}
      page={key}
      connected={!!status?.connected}
      action={
        <Button
          size="xs"
          aria-label={`Conectar com o ${name}`}
          loading={connecting}
          onClick={() => void connect()}
        >
          Conectar
        </Button>
      }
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
    <ServiceCard {...SERVICES.whatsapp}>
      {WHATSAPP_MODES.filter(({ key }) => key !== 'QR' || qr).map(({ key, name, logo }) => {
        const number = items.find((item) => item.mode === key && item.status !== 'DISCONNECTED');
        const reason = blocked(key);
        return (
          <ServiceRow
            key={key}
            logo={<BrandIcon file={logo} size={20} />}
            name={name}
            page="whatsapp"
            connected={number?.status === 'ACTIVE'}
            action={
              // O número que caiu volta pela página dele, com as mesmas conversas.
              number ? (
                <Button asChild size="xs">
                  <Link to={integrationHref('whatsapp')} aria-label={`Reconectar o WhatsApp, ${name}`}>
                    Reconectar
                  </Link>
                </Button>
              ) : (
                <Button
                  size="xs"
                  aria-label={`Conectar o WhatsApp, ${name}`}
                  disabled={!!reason}
                  title={reason}
                  onClick={() => setMode(key)}
                >
                  Conectar
                </Button>
              )
            }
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
        <h2 id={title} className="m-0 text-sm font-semibold text-foreground">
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
          <ServiceCard {...SERVICES.cloud}>
            {drives.map((drive) => (
              <CloudRow key={drive.service.key} drive={drive} />
            ))}
          </ServiceCard>
        )}
        {numbers && <WhatsAppCard overview={numbers} />}
        {charging && (
          <ServiceCard {...SERVICES.charges}>
            {CHARGE_PROVIDERS.map(({ key, provider, name, logo }) => (
              <ServiceRow
                key={key}
                logo={<BrandIcon file={logo} size={20} className="rounded-[4px]" />}
                name={name}
                page={key}
                connected={charging.includes(provider)}
                action={
                  <Button asChild size="xs">
                    <Link to={integrationHref(key)} aria-label={`Conectar com o ${name}`}>
                      Conectar
                    </Link>
                  </Button>
                }
              />
            ))}
          </ServiceCard>
        )}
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
