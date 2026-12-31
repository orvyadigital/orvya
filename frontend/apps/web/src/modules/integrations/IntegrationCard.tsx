import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Badge, Icon, Panel } from '@orvya/ui';
import { cn } from '@orvya/ui/lib/utils';
import { integrationHref, type Integration } from './catalog';

export type IntegrationStatus = { tone: 'success' | 'warning' | 'danger'; label: string } | null;

/** O logo, sem quadro em volta, o mesmo no card e no título da página da integração. */
export const IntegrationMark = ({ children }: { children: ReactNode }) => (
  <span
    aria-hidden
    className="grid shrink-0 place-items-center text-primary [&_:is(svg,[data-symbol])]:size-6"
  >
    {children}
  </span>
);

/**
 * O card inteiro abre a integração. O título fica ao lado do logo (31/12/2026, pedido do dono). Conectada: borda e conector no
 * verde brilhante, o mesmo do número de WhatsApp conectado, sem selo, e fundo verde bem claro, mais forte no hover; a situação
 * segue para os leitores de tela. Sem conexão: conector riscado em cinza claro. O que pede atenção continua escrito, no lugar
 * do conector, e, sem espaço na linha, desce. Nos dois casos, hover cinza claro. Com `action` (Primeiros passos), o card é
 * compacto, o botão toma o lugar do conector e o card não é um link.
 */
export function IntegrationCard({
  item,
  status,
  action,
  compact = !!action,
}: {
  item: Pick<Integration, 'key' | 'label' | 'description' | 'icon'>;
  status: IntegrationStatus;
  action?: ReactNode;
  compact?: boolean;
}) {
  const connected = status?.tone === 'success';
  return (
    <Panel
      as="article"
      className={cn(
        'relative flex h-full flex-col rounded-2xl transition-colors has-[a:focus-visible]:ring-2 has-[a:focus-visible]:ring-ring',
        compact ? 'gap-1 px-3 py-2.5' : 'gap-3 p-4',
        connected ? 'border-whatsapp bg-success-soft/40 hover:bg-success-soft' : !action && 'hover:bg-muted',
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <div className={cn('flex min-w-0 items-center', compact ? 'gap-2' : 'gap-3')}>
          <IntegrationMark>{item.icon}</IntegrationMark>
          <h3 className={cn('m-0 min-w-0 font-medium', compact ? 'text-sm' : 'text-base')}>
            {action ? (
              item.label
            ) : (
              <Link
                to={integrationHref(item.key)}
                className="text-foreground no-underline outline-none after:absolute after:inset-0 after:rounded-2xl"
              >
                {item.label}
              </Link>
            )}
          </h3>
        </div>
        {action ? (
          action
        ) : connected ? (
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
      <p className={cn('m-0 text-muted-foreground', compact ? 'text-xs' : 'text-sm')}>{item.description}</p>
    </Panel>
  );
}
