import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Badge, Button, Card, EmptyState } from '@orvya/ui';
import { dateTime, plural, relative } from '@/lib/format';
import { useOds, useOdsAction } from '../client';
import { odsPath } from '../paths';
import { useSystemAccess } from './access';
import type { Queue, QueuedProof } from './types';

const count = (n: number) => n.toLocaleString('pt-BR');

/** Carimbo do tempo e selo ICP-Brasil dos envelopes concluídos que ainda não saíram. */
export function ProofsCard({ data }: { data: Queue<QueuedProof> }) {
  const { has } = useOds();
  const { canAct } = useSystemAccess();
  const { run, pending } = useOdsAction();
  const [busy, setBusy] = useState<number | null>(null);
  const reissue = async (p: QueuedProof) => {
    setBusy(p.id);
    await run('POST', `/sistema/provas/${p.id}/reemitir`);
    setBusy(null);
  };
  return (
    <Card
      id="provas"
      flush
      wrapperClassName="scroll-mt-24"
      title={
        data.total ? `Provas pendentes ou com falha (${count(data.total)})` : 'Provas pendentes ou com falha'
      }
    >
      {data.items.length ? (
        <ul className="m-0 list-none divide-y divide-border p-0">
          {data.items.map((p) => (
            <li key={p.id} className="flex flex-wrap items-start justify-between gap-3 px-5 py-3">
              <div className="min-w-0 flex-1 basis-64">
                <p className="m-0 flex flex-wrap items-center gap-x-3 text-sm">
                  <span className="font-medium">{p.kind_label}</span>
                  <Badge status tone={p.status === 'failed' ? 'danger' : 'warning'}>
                    {p.status === 'failed' ? 'Com falha' : 'Pendente'}
                  </Badge>
                </p>
                <p className="m-0 text-xs text-muted-foreground">
                  {p.account && has('accounts') ? (
                    <Link to={odsPath.account(p.account.id)}>{p.account.name}</Link>
                  ) : (
                    (p.account?.name ?? 'Conta excluída')
                  )}{' '}
                  · envelope {p.envelope ?? '—'} · {plural(p.attempts, 'tentativa', 'tentativas')}
                  {p.last_attempt_at && (
                    <span title={dateTime(p.last_attempt_at)}> · última {relative(p.last_attempt_at)}</span>
                  )}
                </p>
                {p.status === 'pending' && p.next_attempt_at && (
                  <p className="m-0 text-xs text-muted-foreground">
                    Próxima tentativa em {dateTime(p.next_attempt_at)}.
                  </p>
                )}
                {p.error && (
                  <p
                    title={p.error}
                    className={`m-0 mt-1 line-clamp-2 text-xs ${p.status === 'failed' ? 'text-destructive' : 'text-muted-foreground'}`}
                  >
                    {p.error}
                  </p>
                )}
              </div>
              {canAct && (
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={`Reemitir ${p.kind_label} do envelope ${p.envelope ?? ''}`}
                  loading={busy === p.id}
                  disabled={pending}
                  onClick={() => void reissue(p)}
                >
                  Reemitir
                </Button>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState compact illustration="alerts-ok" title="Nenhuma prova pendente ou com falha" />
      )}
      {data.total > data.items.length && (
        <p className="m-0 border-0 border-t border-solid border-border px-5 py-3 text-xs text-muted-foreground">
          Mostrando as {data.items.length} mais recentes de {count(data.total)}.
        </p>
      )}
    </Card>
  );
}
