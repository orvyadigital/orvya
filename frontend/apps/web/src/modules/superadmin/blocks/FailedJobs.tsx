import { useState } from 'react';
import { Button, Card, EmptyState } from '@orvya/ui';
import { dateTime, relative } from '@/lib/format';
import { useConfirmDetails, type ConfirmDetails } from './confirm';

export interface FailedJob {
  id: string;
  name: string;
  queue?: string | null;
  error: string | null;
  at: string | null;
}

const count = (n: number) => n.toLocaleString('pt-BR');

/** Reprocessar todas: o mesmo aviso no Sistema de cada app e no Painel geral. */
export const retryAllJobs = (total: number): ConfirmDetails => ({
  title: 'Reprocessar as tarefas com falha?',
  body: [
    `${total === 1 ? 'A tarefa volta' : `As ${count(total)} tarefas voltam`} para a fila e rodam de novo agora: e-mails, mensagens e avisos a outros sistemas podem sair outra vez.`,
  ],
  confirm: total === 1 ? 'Reprocessar' : 'Reprocessar todas',
});

/** Tarefas da fila que falharam de vez, para reprocessar depois de corrigir a causa ou descartar. */
export function FailedJobsCard({
  jobs,
  total,
  canAct,
  pending,
  onRetry,
  onDiscard,
  onRetryAll,
}: {
  jobs: FailedJob[];
  total: number;
  canAct: boolean;
  pending: boolean;
  onRetry: (job: FailedJob) => Promise<unknown>;
  onDiscard: (job: FailedJob) => Promise<unknown>;
  onRetryAll: () => Promise<unknown>;
}) {
  const ask = useConfirmDetails();
  const [busy, setBusy] = useState<string | null>(null);
  const retry = async (job: FailedJob) => {
    setBusy(job.id);
    await onRetry(job);
    setBusy(null);
  };
  const discard = async (job: FailedJob) => {
    const ok = await ask({
      title: 'Descartar a tarefa com falha?',
      details: [
        { label: 'Tarefa', value: job.name },
        ...(job.queue ? [{ label: 'Fila', value: job.queue }] : []),
        ...(job.at ? [{ label: 'Falhou', value: dateTime(job.at) }] : []),
      ],
      body: [
        'A tarefa sai da lista e não roda mais: o que ela faria (e-mail, mensagem, aviso) não acontece. Não dá para desfazer.',
      ],
      confirm: 'Descartar tarefa',
      danger: true,
    });
    if (ok) await onDiscard(job);
  };
  return (
    <Card
      id="jobs"
      flush
      wrapperClassName="scroll-mt-24"
      title={total ? `Tarefas com falha (${count(total)})` : 'Tarefas com falha'}
      action={
        canAct &&
        total > 1 && (
          <Button
            size="sm"
            variant="outline"
            disabled={pending}
            onClick={async () => {
              if (await ask(retryAllJobs(total))) await onRetryAll();
            }}
          >
            Reprocessar todas
          </Button>
        )
      }
    >
      {jobs.length ? (
        <ul className="m-0 list-none divide-y divide-border p-0">
          {jobs.map((job) => (
            <li key={job.id} className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1 px-5 py-3">
              <div className="min-w-0 flex-1 basis-64">
                <p className="m-0 text-sm [overflow-wrap:anywhere]">
                  <span className="font-medium">{job.name}</span>
                  {job.queue && <span className="text-muted-foreground"> · fila {job.queue}</span>}
                </p>
                <p
                  className="m-0 mt-0.5 line-clamp-2 text-xs text-destructive"
                  title={job.error ?? undefined}
                >
                  {job.error || 'Sem a mensagem do erro.'}
                </p>
                {job.at && (
                  <p className="m-0 mt-0.5 text-xs text-muted-foreground" title={dateTime(job.at)}>
                    {relative(job.at)}
                  </p>
                )}
              </div>
              {canAct && (
                <div className="flex gap-1">
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={`Reprocessar ${job.name}`}
                    loading={busy === job.id}
                    disabled={pending}
                    onClick={() => void retry(job)}
                  >
                    Reprocessar
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={`Descartar ${job.name}`}
                    className="text-destructive"
                    disabled={pending}
                    onClick={() => void discard(job)}
                  >
                    Descartar
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState compact illustration="alerts-ok" title="Nenhuma tarefa com falha" />
      )}
      {total > jobs.length && (
        <p className="m-0 border-0 border-t border-solid border-border px-5 py-3 text-xs text-muted-foreground">
          Mostrando as {jobs.length} mais recentes de {count(total)}.
        </p>
      )}
    </Card>
  );
}
