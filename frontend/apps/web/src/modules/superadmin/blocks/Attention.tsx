import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Badge, Card, EmptyState, Icon, StatusDot } from '@orvya/ui';
import { useSaPerms } from '../ui';

/** Um ponto que pede atenção, com o caminho para resolver. */
export interface AttentionItem {
  key: string;
  label: string;
  detail?: ReactNode;
  count?: number;
  /** `info`: vale saber ou preparar, mas nada está parado. */
  tone: 'danger' | 'warning' | 'info';
  to?: string | null;
  /** De quem é (Servidor, Orvya, ODSign), no painel que junta os dois apps. */
  source?: string;
  /** O que se resolve daqui mesmo, no fim da linha. */
  action?: ReactNode;
}

const ORDER = { danger: 0, warning: 1, info: 2 };
/** Do mais grave ao que só vale saber, na ordem em que vieram. */
export const bySeverity = (items: AttentionItem[]) =>
  [...items].sort((a, b) => ORDER[a.tone] - ORDER[b.tone]);
/** Quantos pontos estão de fato com problema. */
export const problems = (items: AttentionItem[]) => items.filter((item) => item.tone !== 'info').length;

/** "Precisa de atenção": a mesma lista no Painel de cada app e no geral. */
export function AttentionCard({
  title = 'Precisa de atenção',
  items,
  empty = 'Tudo em dia',
}: {
  title?: string;
  items: AttentionItem[];
  empty?: string;
}) {
  return (
    <Card title={title} flush>
      {items.length ? (
        <ul className="m-0 list-none divide-y divide-border p-0">
          {bySeverity(items).map((item) => (
            <Row key={item.key} item={item} />
          ))}
        </ul>
      ) : (
        <EmptyState compact illustration="alerts-ok" title={empty} />
      )}
    </Card>
  );
}

const ROW = 'flex min-h-12 min-w-0 flex-1 items-center gap-3 px-5 py-2.5 text-foreground no-underline';

function Row({ item: { label, detail, count, tone, to: target, source, action } }: { item: AttentionItem }) {
  const { canOpen } = useSaPerms();
  const to = target && canOpen(target) ? target : null;
  const body = (
    <>
      <StatusDot tone={tone} />
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-medium">
          {label}
          {source && <Badge tone="neutral">{source}</Badge>}
        </span>
        {detail && (
          <span className="block text-xs text-muted-foreground [overflow-wrap:anywhere]">{detail}</span>
        )}
      </span>
      {count !== undefined && (
        <span className="text-sm font-semibold tabular-nums">{count.toLocaleString('pt-BR')}</span>
      )}
      {to && <Icon name="angle-right" aria-hidden className="shrink-0 text-muted-foreground" />}
    </>
  );
  return (
    <li className="flex items-center">
      {to ? (
        <Link to={to} className={`${ROW} hover:bg-muted/50`}>
          {body}
        </Link>
      ) : (
        <div className={ROW}>{body}</div>
      )}
      {action && <span className="shrink-0 pr-4">{action}</span>}
    </li>
  );
}
