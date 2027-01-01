import { useState, type ReactNode } from 'react';
import { Badge, Banner, Button, Card, CodeBlock, EmptyState, Icon, type BadgeTone } from '@orvya/ui';
import { dateTime } from '@/lib/format';

export type ReleaseState = 'pending' | 'running' | 'success' | 'failed' | 'canceled';
export interface Release {
  id: string;
  version: string;
  previous: string | null;
  notes: string;
  changes?: string[];
  state: ReleaseState;
  stateLabel: string;
  log: string | null;
  requestedBy: string | null;
  at: string | null;
}

const LIMIT = 5;
const TONES: Record<ReleaseState, BadgeTone> = {
  pending: 'warning',
  running: 'info',
  success: 'success',
  failed: 'danger',
  canceled: 'neutral',
};

/** A troca de versão em andamento, com o registro ao vivo. `offline`: o app reinicia no meio e fica instantes sem responder. */
export function ActiveRelease({
  release: r,
  app,
  offline,
  onCancel,
  canceling,
}: {
  release: Release;
  app: string;
  offline: boolean;
  /** Só enquanto o pedido espera na fila. */
  onCancel?: () => void;
  canceling?: boolean;
}) {
  return (
    <Banner
      tone="progress"
      title={`Troca de versão: ${r.previous ?? '—'} → ${r.version}`}
      action={
        onCancel &&
        r.state === 'pending' && (
          <Button size="sm" variant="ghost" loading={canceling} onClick={onCancel}>
            Cancelar pedido
          </Button>
        )
      }
    >
      {r.stateLabel}
      {offline && ` · ${app} reiniciando, aguardando voltar…`}
      {r.log && <Log log={r.log} version={r.version} />}
    </Banner>
  );
}

const Log = ({ log, version, className }: { log: string; version: string; className?: string }) => (
  <CodeBlock
    variant="terminal"
    wrap
    label={`Registro da versão ${version}`}
    className={`mt-2 ${className ?? ''}`}
  >
    {log}
  </CodeBlock>
);

/** Histórico de versões: as notas e o registro de cada troca abrem na própria linha. */
export function ReleaseHistoryCard({ releases, activeId }: { releases: Release[]; activeId?: string }) {
  const [all, setAll] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  return (
    <Card
      title="Histórico de versões"
      flush
      action={
        releases.length > LIMIT && (
          <Button size="sm" variant="ghost" aria-expanded={all} onClick={() => setAll(!all)}>
            {all ? 'Mostrar menos' : `Ver todas (${releases.length})`}
          </Button>
        )
      }
    >
      {releases.length ? (
        <ul className="m-0 list-none divide-y divide-border p-0 text-sm">
          {(all ? releases : releases.slice(0, LIMIT)).map((r) => (
            <li key={r.id}>
              <button
                type="button"
                className="flex w-full cursor-pointer flex-wrap items-center gap-x-3 gap-y-1 border-0 bg-transparent px-5 py-2.5 text-left text-foreground hover:bg-muted/50"
                aria-expanded={open === r.id}
                onClick={() => setOpen(open === r.id ? null : r.id)}
              >
                <strong>{r.version}</strong>
                {r.previous && <span className="text-xs text-muted-foreground">antes {r.previous}</span>}
                <Badge status tone={TONES[r.state]}>
                  {r.stateLabel}
                </Badge>
                <span className="ml-auto text-xs text-muted-foreground">
                  {r.at && dateTime(r.at)}
                  {r.requestedBy && ` · ${r.requestedBy}`}
                </span>
                <Icon name={open === r.id ? 'angle-up' : 'angle-down'} aria-hidden />
              </button>
              {open === r.id && (
                <div className="px-5 pb-4">
                  {r.notes && <p className="m-0 whitespace-pre-line [overflow-wrap:anywhere]">{r.notes}</p>}
                  {!!r.changes?.length && (
                    <ul className="mt-1 mb-0 pl-5">
                      {r.changes.map((change, i) => (
                        <li key={i}>{change}</li>
                      ))}
                    </ul>
                  )}
                  {r.log && activeId !== r.id && <Log log={r.log} version={r.version} className="max-h-80" />}
                </div>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState compact illustration="history" title="Nenhuma troca de versão registrada" />
      )}
    </Card>
  );
}

/** Versão e ambiente de um app, com as mesmas linhas nos dois. */
export function InstallationCard({
  version,
  commit,
  environment,
  debug,
  laravel,
  php,
}: {
  version: string;
  commit?: string | null;
  environment: string;
  debug: boolean;
  laravel: string;
  php: string;
}) {
  const rows: [ReactNode, ReactNode][] = [
    ['Versão', <strong key="version">{version}</strong>],
    ...(commit
      ? ([
          [
            'Commit',
            <code key="commit" className="text-xs">
              {commit}
            </code>,
          ],
        ] as [ReactNode, ReactNode][])
      : []),
    ['Ambiente', `${environment}${debug ? ' · depuração ligada' : ''}`],
    ['Laravel', laravel],
    ['PHP', php],
  ];
  return <Card title="Instalação" rows={rows} />;
}
