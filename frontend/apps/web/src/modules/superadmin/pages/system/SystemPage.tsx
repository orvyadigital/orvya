import { useState } from 'react';
import { useToast } from '@orvya/ui';
import { FailedJobsCard } from '../../blocks/FailedJobs';
import { Load } from '../../blocks/Load';
import { RecentErrorsCard } from '../../blocks/RecentErrors';
import { ActiveRelease, InstallationCard, ReleaseHistoryCard } from '../../blocks/Releases';
import { ServicesCard } from '../../blocks/services';
import { AgentBanner, MaintenanceBanner, SystemActions, SystemLayout } from '../../blocks/System';
import { useConfirmDetails } from '../../blocks/confirm';
import { settingsPath } from '../../paths';
import { useSaPerms } from '../../ui';
import {
  toJob,
  toRelease,
  toServices,
  useActiveRelease,
  useDashboard,
  useFailedJobs,
  useSystem,
  useSystemAction,
} from './data';
import { ReleaseDrawer } from './ReleaseDrawer';
import type { Release } from './types';

export const CLEAR_ERRORS = {
  title: 'Limpar os erros do Orvya?',
  body: ['A lista começa de novo. Os registros continuam na saída dos contêineres, no servidor.'],
  confirm: 'Limpar',
  danger: true,
};

/** Sistema do Orvya: serviços, instalação, erros, tarefas com falha e versões. */
export default function SystemPage() {
  const { canWrite } = useSaPerms();
  const system = useSystem();
  const dashboard = useDashboard();
  const jobs = useFailedJobs();
  const { run, pending, refresh } = useSystemAction();
  const ask = useConfirmDetails();
  const [releasing, setReleasing] = useState(false);
  const d = system.data;
  return (
    <SystemLayout
      ready={!!d && !!jobs.data}
      actions={
        d &&
        canWrite && (
          <SystemActions
            actions={d.actions}
            failedJobs={jobs.data?.total ?? 0}
            pending={pending}
            releasing={!!d.active}
            onAction={(key) => void run('POST', `actions/${key}`)}
            onRelease={() => setReleasing(true)}
          />
        )
      }
      alerts={
        <>
          {d?.active && <Active key={d.active.id} release={d.active} canCancel={canWrite} />}
          {dashboard.data?.maintenance.enabled && <MaintenanceBanner to={settingsPath('maintenance')} />}
          {d && !d.deployAgent && <AgentBanner command="sudo scripts/install-host-agents.sh" />}
        </>
      }
      versions={
        <Load query={system}>
          {(s) => <ReleaseHistoryCard releases={s.releases.map(toRelease)} activeId={s.active?.id} />}
        </Load>
      }
    >
      <Load query={dashboard}>{(x) => <ServicesCard services={toServices(x.services)} />}</Load>
      <Load query={system}>
        {({ version: v, errors }) => (
          <div className="flex min-w-0 flex-col gap-5">
            <InstallationCard
              version={v.current}
              commit={v.gitSha}
              environment={v.environment}
              debug={v.debug}
              laravel={v.laravel}
              php={v.php}
            />
            <RecentErrorsCard
              errors={errors}
              clearing={pending}
              clear={
                canWrite
                  ? [
                      {
                        label: 'Orvya',
                        run: async () => {
                          if (await ask(CLEAR_ERRORS))
                            await run('DELETE', 'errors', { success: 'Lista de erros limpa.' });
                        },
                      },
                    ]
                  : []
              }
            />
          </div>
        )}
      </Load>
      <Load query={jobs}>
        {({ total, items }) => (
          <FailedJobsCard
            jobs={items.map(toJob)}
            total={total}
            canAct={canWrite}
            pending={pending}
            onRetry={(job) => run('POST', `failed-jobs/${job.id}/retry`)}
            onDiscard={(job) => run('DELETE', `failed-jobs/${job.id}`)}
            onRetryAll={() => run('POST', 'actions/retry-failed')}
          />
        )}
      </Load>
      {releasing && d && (
        <ReleaseDrawer
          data={d}
          onClose={() => setReleasing(false)}
          onRequested={() => {
            setReleasing(false);
            refresh();
          }}
        />
      )}
    </SystemLayout>
  );
}

function Active({ release, canCancel }: { release: Release; canCancel: boolean }) {
  const toast = useToast();
  const { run, pending, refresh } = useSystemAction();
  const now = useActiveRelease(release, (version) => {
    toast.success(`Troca de versão encerrada. Versão no ar: ${version}.`);
    refresh();
  });
  return (
    <ActiveRelease
      release={toRelease(now.release)}
      app="Orvya"
      offline={now.offline}
      canceling={pending}
      onCancel={
        canCancel
          ? () => void run('POST', `releases/${release.id}/cancel`, { success: 'Troca de versão cancelada.' })
          : undefined
      }
    />
  );
}
