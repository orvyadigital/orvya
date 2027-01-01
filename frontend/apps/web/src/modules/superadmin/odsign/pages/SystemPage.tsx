import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Banner, CopyButton } from '@orvya/ui';
import type { ConfirmDetails } from '../../blocks/confirm';
import { FailedJobsCard } from '../../blocks/FailedJobs';
import { Load } from '../../blocks/Load';
import { RecentErrorsCard } from '../../blocks/RecentErrors';
import { ActiveRelease, InstallationCard, ReleaseHistoryCard } from '../../blocks/Releases';
import { ServicesCard } from '../../blocks/services';
import { AgentBanner, MaintenanceBanner, SystemActions, SystemLayout } from '../../blocks/System';
import { ODS_KEY, useOdsAction, useOdsJson } from '../client';
import { odsPath } from '../paths';
import { useOdsAsk } from '../shared/actions';
import { useSystemAccess } from '../system/access';
import {
  activeRelease,
  systemActions,
  toOdsJob,
  toOdsRelease,
  toOdsServices,
  useOdsSystem,
} from '../system/data';
import { ProofsCard } from '../system/ProofsCard';
import { ReleaseModal } from '../system/ReleaseModal';
import type { Release, ReleaseStatusResponse } from '../system/types';

export const CLEAR_ODS_ERRORS: ConfirmDetails = {
  title: 'Limpar os erros do ODSign?',
  body: ['O arquivo de registro da aplicação é apagado. Não dá para desfazer.'],
  confirm: 'Limpar',
  danger: true,
};

/** Sistema do ODSign: serviços, instalação, erros, tarefas com falha, provas e versões. */
export default function SystemPage() {
  const q = useOdsSystem();
  const { canRead, canAct } = useSystemAccess();
  const { run, pending } = useOdsAction();
  const { askRun, pending: clearing } = useOdsAsk();
  const [releasing, setReleasing] = useState(false);
  const d = q.data?.system;
  const active = d ? activeRelease(d.releases) : null;
  return (
    <SystemLayout
      ready={!!d}
      actions={
        d &&
        canAct && (
          <SystemActions
            actions={systemActions(d.actions)}
            failedJobs={q.data?.failedJobs.total ?? 0}
            pending={pending}
            releasing={!!active}
            onAction={(key) => void run('POST', `/sistema/acao/${key}`)}
            onRelease={() => setReleasing(true)}
          />
        )
      }
      alerts={
        d && (
          <>
            {active && <Active key={active.id} release={active} live={canRead} canCancel={canAct} />}
            {d.details.maintenance && (
              <MaintenanceBanner
                to={odsPath.settings('maintenance')}
                action={
                  canAct &&
                  d.maintenanceUrl && (
                    <CopyButton
                      size="sm"
                      text={d.maintenanceUrl}
                      label="Copiar o link de acesso"
                      message="Link copiado."
                    />
                  )
                }
              />
            )}
            {!d.deployAgent &&
              (d.details.hosting === 'shared' ? (
                <Banner tone="warning" title="Agente da hospedagem ainda não rodou">
                  Confira a tarefa agendada no painel da hospedagem: é ela que roda a troca de versão. Sem
                  ela, os pedidos ficam aguardando.
                </Banner>
              ) : (
                <AgentBanner command="sudo scripts/install-deploy-agent.sh" />
              ))}
          </>
        )
      }
      versions={
        <Load query={q}>
          {({ system }) => (
            <ReleaseHistoryCard
              releases={system.releases.map(toOdsRelease)}
              activeId={active ? String(active.id) : undefined}
            />
          )}
        </Load>
      }
    >
      <Load query={q}>
        {({ system, failedJobs, proofs }) => (
          <>
            <ServicesCard services={toOdsServices(system)} />
            <div className="flex min-w-0 flex-col gap-5">
              <InstallationCard
                version={system.details.app_version}
                environment={system.details.environment}
                debug={system.details.debug}
                laravel={system.details.laravel}
                php={system.details.php}
              />
              <RecentErrorsCard
                errors={system.errors}
                clearing={clearing}
                clear={
                  canAct
                    ? [
                        {
                          label: 'ODSign',
                          run: () => void askRun(CLEAR_ODS_ERRORS, 'DELETE', '/sistema/erros'),
                        },
                      ]
                    : []
                }
              />
            </div>
            <FailedJobsCard
              jobs={failedJobs.items.map(toOdsJob)}
              total={failedJobs.total}
              canAct={canAct}
              pending={pending}
              onRetry={(job) => run('POST', `/sistema/jobs/${job.id}/reprocessar`)}
              onDiscard={(job) => run('DELETE', `/sistema/jobs/${job.id}`)}
              onRetryAll={() => run('POST', '/sistema/acao/retry-failed')}
            />
            <ProofsCard data={proofs} />
          </>
        )}
      </Load>
      {releasing && d && <ReleaseModal data={d} onClose={() => setReleasing(false)} />}
    </SystemLayout>
  );
}

/** A troca em andamento, com o registro ao vivo. O ODSign reinicia no meio e fica instantes sem responder. */
function Active({ release: r, live, canCancel }: { release: Release; live: boolean; canCancel: boolean }) {
  const client = useQueryClient();
  const { run, pending } = useOdsAction();
  const q = useOdsJson<ReleaseStatusResponse>('/sistema/versoes/status', undefined, {
    enabled: live,
    refetchInterval: 3000,
  });
  const now = q.data?.active;
  const changed = !!q.data && now?.status !== r.status;
  // `dataUpdatedAt`: a cada resposta, até a página mostrar a situação nova.
  useEffect(() => {
    if (changed) void client.invalidateQueries({ queryKey: [...ODS_KEY, 'page', '/dashboard'] });
  }, [changed, q.dataUpdatedAt, client]);
  return (
    <ActiveRelease
      release={{ ...toOdsRelease(r), log: now?.log ?? r.log }}
      app="ODSign"
      offline={q.failureCount > 0}
      canceling={pending}
      onCancel={canCancel ? () => void run('POST', `/sistema/versoes/${r.id}/cancelar`) : undefined}
    />
  );
}
