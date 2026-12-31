import { useId } from 'react';
import { Badge, Button, Icon, IconButton } from '@orvya/ui';
import { cn } from '@orvya/ui/lib/utils';
import { useDrive, useDrives } from '@/modules/drive/DriveProvider';
import type { DriveKey } from '@/modules/drive/formats';
import { DRIVE_SERVICES } from '@/modules/drive/services';
import { useFirstStepsAvailable, useHiddenPiece } from './api';
import { CLOUDS, GROUPS } from './steps';
import { useOpenStep } from './useOpenStep';

/**
 * Traga sua nuvem para o Orvya: um cartão para cada nuvem, com a marca oficial, numa faixa de destaque. É o mesmo bloco em
 * Primeiros passos e no alto do Início, onde ele pode ser ocultado (`onClose`).
 */
export function ConnectCloud({
  clouds,
  onClose,
}: {
  clouds: { key: DriveKey; done: boolean }[];
  onClose?: () => void;
}) {
  const title = useId();
  const { connect } = useOpenStep();
  return (
    <section
      aria-labelledby={title}
      className="@container/connect rounded-2xl bg-linear-to-br from-primary/15 to-primary/5 p-6 max-sm:p-4"
    >
      <div className="flex items-start justify-between gap-4">
        <h2 id={title} className="m-0 font-heading text-xl leading-7 font-semibold text-foreground">
          {GROUPS.connect}
        </h2>
        {onClose && (
          <IconButton label="Ocultar" className="-mt-1 -mr-2 shrink-0 rounded-full!" onClick={onClose}>
            <Icon name="times" />
          </IconButton>
        )}
      </div>
      <ul
        className={cn(
          'm-0 mt-5 grid list-none gap-4 p-0',
          // Os quatro na mesma linha; sem lugar para ela, dois e dois, e nunca três e um.
          clouds.length === 4
            ? 'grid-cols-1 @min-[24rem]/connect:grid-cols-2 @min-[45rem]/connect:grid-cols-4'
            : 'grid-cols-[repeat(auto-fit,minmax(min(100%,11.5rem),1fr))]',
        )}
      >
        {clouds.map(({ key, done }) => {
          const { name, Icon: Logo } = DRIVE_SERVICES[key];
          return (
            <li key={key} className="flex min-w-0 flex-col rounded-xl bg-card p-4 shadow-sm">
              <h3 className="m-0 flex h-8 items-center gap-2 text-base font-medium whitespace-nowrap text-foreground">
                <Logo size={24} />
                {name}
              </h3>
              <p className="m-0 mt-3 mb-5 flex-1 text-sm text-muted-foreground">{CLOUDS[key]}</p>
              <div className="flex min-h-9 items-center justify-end">
                {done ? (
                  <Badge tone="success">
                    <Icon name="check-circle" size="xs" aria-hidden />
                    Conectado
                  </Badge>
                ) : (
                  <Button aria-label={`Conectar com o ${name}`} onClick={() => connect(key)}>
                    Conectar
                  </Button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** No alto do Início: sai sozinho quando uma das nuvens está conectada, e a pessoa pode ocultá-lo de vez. */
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
