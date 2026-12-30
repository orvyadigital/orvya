import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Button, CircleIconButton, Icon, Modal, rowActionsClass } from '@orvya/ui';
import { cn } from '@orvya/ui/lib/utils';

/** Medidas da pílula ao lado do nome nas listas: o botão da prévia e, nos processos, o de copiar e o do monitoramento. */
export const namePillClass = 'h-6! w-9! [&_:is(svg,[data-symbol])]:size-4!';

/** Botões ao lado do nome que só aparecem com o mouse ou o foco na linha (sempre, no toque e nos cartões). */
export const NameHoverActions = ({ children }: { children: ReactNode }) => (
  <span
    className={cn(
      rowActionsClass,
      'shrink-0 max-lg:pointer-events-auto max-lg:translate-x-0 max-lg:opacity-100',
    )}
  >
    {children}
  </span>
);

/** O botão da prévia, logo depois do nome nas listas de contatos, processos e envelopes. */
export const PreviewButton = ({ name, onClick }: { name: string; onClick: () => void }) => (
  <NameHoverActions>
    <CircleIconButton label={`Prévia de ${name}`} title="Prévia" onClick={onClick} className={namePillClass}>
      <Icon name="preview-panel" />
    </CircleIconButton>
  </NameHoverActions>
);

/** Rótulo à esquerda e valor à direita, numa linha; com `wrap`, o valor longo quebra em vez de ser cortado. */
export const PreviewLine = ({
  label,
  wrap,
  children,
}: {
  label: string;
  wrap?: boolean;
  children: ReactNode;
}) => (
  <div className="flex min-w-0 items-baseline justify-between gap-4 py-1 text-sm">
    <dt className="shrink-0 text-muted-foreground">{label}</dt>
    <dd
      className={cn('m-0 min-w-0 text-right text-foreground', wrap ? '[overflow-wrap:anywhere]' : 'truncate')}
    >
      {children}
    </dd>
  </div>
);

/** A gaveta da prévia, sem sair da lista: o nome com o selo, o resumo e o botão que abre o registro. */
export function PreviewDrawer({
  name,
  badge,
  extra,
  open,
  onClose,
  children,
}: {
  name: string;
  badge?: ReactNode;
  /** Abaixo do nome (etiquetas). */
  extra?: ReactNode;
  open: { label: string; to: string };
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <Modal
      open
      placement="drawer"
      size="narrow"
      onClose={onClose}
      // Uma linha só: o nome que não cabe termina em "…" (inteiro na dica) e o selo continua à vista. O nome acessível da
      // gaveta é só o do registro.
      ariaLabel={name}
      title={
        <span className="flex min-w-0 items-center gap-2">
          <span className="truncate" title={name}>
            {name}
          </span>
          {badge && <span className="inline-flex shrink-0">{badge}</span>}
        </span>
      }
      smallTitle
      headerExtra={extra}
      footer={
        <Button asChild>
          <Link to={open.to}>{open.label}</Link>
        </Button>
      }
    >
      <div className="flex flex-col gap-5">{children}</div>
    </Modal>
  );
}
