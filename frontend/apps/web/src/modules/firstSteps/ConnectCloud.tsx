import { useId } from 'react';
import { Button, CircleIconButton, Icon } from '@orvya/ui';
import { cn } from '@orvya/ui/lib/utils';
import { useDrive, useDrives } from '@/modules/drive/DriveProvider';
import type { DriveKey } from '@/modules/drive/formats';
import { DRIVE_SERVICES } from '@/modules/drive/services';
import { IntegrationCard } from '@/modules/integrations/IntegrationCard';
import { useFirstStepsAvailable, useHiddenPiece } from './api';
import { CLOUDS, GROUPS, STEPS_SURFACE } from './steps';

/** O card da nuvem em Integrações, com o Conectar nele; conectada, o card abre a página dela. */
function Cloud({ service, done }: { service: DriveKey; done: boolean }) {
  const { name, Icon: Logo } = DRIVE_SERVICES[service];
  const { connect, connecting } = useDrive(service);
  return (
    <IntegrationCard
      compact
      item={{ key: service, label: name, description: CLOUDS[service], icon: <Logo size={24} /> }}
      status={done ? { tone: 'success', label: 'Conectado' } : null}
      action={
        !done && (
          <Button
            size="xs"
            aria-label={`Conectar com o ${name}`}
            loading={connecting}
            onClick={() => void connect()}
          >
            Conectar
          </Button>
        )
      }
    />
  );
}

/**
 * Traga sua nuvem para o Orvya: um card para cada nuvem, na superfície do cartão do menu lateral. É o mesmo bloco em
 * Primeiros passos e no Início, onde ele pode ser ocultado (`onClose`).
 */
export function ConnectCloud({
  clouds,
  onClose,
}: {
  clouds: { key: DriveKey; done: boolean }[];
  onClose?: () => void;
}) {
  const title = useId();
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
      <div className="@container/connect">
        <ul
          aria-label="Nuvens"
          className={cn(
            'm-0 grid list-none gap-3 p-0',
            // Os quatro na mesma linha; sem lugar para ela, dois e dois, e nunca três e um.
            clouds.length === 4
              ? 'grid-cols-1 @min-[31rem]/connect:grid-cols-2 @min-[62rem]/connect:grid-cols-4'
              : 'grid-cols-[repeat(auto-fit,minmax(min(100%,15rem),1fr))]',
          )}
        >
          {clouds.map(({ key, done }) => (
            <li key={key} className="min-w-0">
              <Cloud service={key} done={done} />
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/** No Início, no topo da coluna principal: sai sozinho quando uma das nuvens está conectada, e a pessoa pode ocultá-lo de vez. */
export function HomeConnectCloud() {
  const available = useFirstStepsAvailable();
  const drives = useDrives();
  const [hidden, hide] = useHiddenPiece('connect_cloud');
  // Só depois de saber a situação das quatro: senão o bloco piscaria para quem já conectou uma delas.
  const loading = [
    useDrive('google-drive').loading,
    useDrive('onedrive').loading,
    useDrive('dropbox').loading,
    useDrive('box').loading,
  ].some(Boolean);
  if (!available || hidden || loading || !drives.length || drives.some((drive) => drive.status?.connected))
    return null;
  return (
    <ConnectCloud
      clouds={drives.map(({ service }) => ({ key: service.key, done: false }))}
      onClose={() => hide(true)}
    />
  );
}
