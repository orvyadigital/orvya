import { useQueryClient } from '@tanstack/react-query';
import { Badge, Button, Dropdown, Icon, PageHeader, Skeleton, type MenuItem } from '@orvya/ui';
import { api } from '@/lib/api';
import { dateTime } from '@/lib/format';
import { AttentionCard, problems } from '../blocks/Attention';
import { useConfirmDetails } from '../blocks/confirm';
import { retryAllJobs } from '../blocks/FailedJobs';
import { RecentErrorsCard } from '../blocks/RecentErrors';
import { SYSTEM_CONFIRM } from '../blocks/System';
import { StaleNotice } from '../components/shared';
import { ODS_KEY, OdsConfirmProvider, useOdsAction } from '../odsign/client';
import { useOdsNotices } from '../odsign/Notices';
import { fromOdsign } from '../odsign/paths';
import { CLEAR_ODS_ERRORS } from '../odsign/pages/SystemPage';
import { ResourceCards } from '../pages/system/ResourceCards';
import { useResources, useSystemAction } from '../pages/system/data';
import { CLEAR_ERRORS } from '../pages/system/SystemPage';
import { useSaPerms } from '../ui';
import { useApps, type AppView } from './data';
import { serverAttention, type Fix, type HealthItem } from './health';
import { OdsMissing, type App } from './shared';

/**
 * Início do Dashboard: o uso da VPS e o que precisa de atenção nos dois apps que ela roda, com o que se corrige daqui mesmo.
 * Os serviços e as versões ficam no Sistema de cada app; os dados da máquina, em Servidor; o do negócio, no Início do app.
 */
export default function GeneralDashboardPage() {
  return (
    <OdsConfirmProvider>
      <GeneralDashboard />
    </OdsConfirmProvider>
  );
}

const FIX_LABEL: Record<Fix, string> = { 'retry-failed': 'Reprocessar', 'restart-workers': 'Reiniciar' };

function GeneralDashboard() {
  const { canWrite } = useSaPerms();
  const apps = useApps();
  const resources = useResources();
  const { fix, clearErrors, pending } = useFixes(apps);
  const security = useSecurityNotices();
  const loading = apps.some((a) => a.loading);
  const items = [...serverAttention(resources.data), ...security, ...apps.flatMap((a) => a.attention)].map(
    (item) => ({
      ...item,
      action:
        item.action ??
        (item.fix && item.app && canWrite && (
          <Button
            size="sm"
            variant="outline"
            aria-label={`${FIX_LABEL[item.fix]}: ${item.label}, ${item.source}`}
            disabled={pending}
            onClick={() => void fix(item.app!, item.fix!)}
          >
            {FIX_LABEL[item.fix]}
          </Button>
        )),
    }),
  );
  return (
    <>
      <PageHeader
        title="Início"
        actions={
          <>
            {!loading && <State items={items} />}
            {canWrite && <Fixes apps={apps} pending={pending} onFix={fix} />}
          </>
        }
      />
      {resources.isError && resources.data && (
        <StaleNotice what="o uso do servidor" onRetry={() => void resources.refetch()} />
      )}
      <ResourceCards />
      <div className="mt-5">
        <OdsMissing module="system" />
      </div>
      <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-2">
        <div className="min-w-0">
          {loading && !items.length ? <Skeleton height={56} count={3} /> : <AttentionCard items={items} />}
        </div>
        <div className="min-w-0">
          <RecentErrorsCard
            errors={apps.flatMap((a) => a.errors)}
            clearing={pending}
            clear={
              canWrite
                ? apps
                    .filter((a) => a.errors.length)
                    .map((a) => ({ label: a.name, run: () => void clearErrors(a.app) }))
                : []
            }
          />
        </div>
      </div>
    </>
  );
}

function State({ items }: { items: HealthItem[] }) {
  const n = problems(items);
  if (!n)
    return (
      <Badge status tone="success">
        Tudo funcionando
      </Badge>
    );
  return (
    <Badge status tone={items.some((i) => i.tone === 'danger') ? 'danger' : 'warning'}>
      {n === 1 ? '1 ponto pede atenção' : `${n} pontos pedem atenção`}
    </Badge>
  );
}

/** As correções dos dois apps: cada uma pede a confirmação e vai ao app dela. */
function useFixes(apps: AppView[]) {
  const ask = useConfirmDetails();
  const orvya = useSystemAction();
  const odsign = useOdsAction();
  const act = (app: App, key: string) =>
    app === 'orvya' ? orvya.run('POST', `actions/${key}`) : odsign.run('POST', `/sistema/acao/${key}`);
  return {
    pending: orvya.pending || odsign.pending,
    fix: async (app: App, key: string) => {
      const view = apps.find((a) => a.app === app);
      const confirm = key === 'retry-failed' ? retryAllJobs(view?.failedJobs ?? 0) : SYSTEM_CONFIRM[key];
      if (confirm && !(await ask({ ...confirm, details: [{ label: 'App', value: view?.name }] }))) return;
      await act(app, key);
    },
    clearErrors: async (app: App) => {
      if (!(await ask(app === 'orvya' ? CLEAR_ERRORS : CLEAR_ODS_ERRORS))) return;
      if (app === 'orvya') await orvya.run('DELETE', 'errors', { success: 'Lista de erros limpa.' });
      else await odsign.run('DELETE', '/sistema/erros');
    },
  };
}

/** Correções que não dependem de um problema na lista: cache e filas de cada app. */
function Fixes({
  apps,
  pending,
  onFix,
}: {
  apps: AppView[];
  pending: boolean;
  onFix: (app: App, key: string) => Promise<void>;
}) {
  const items = apps.flatMap(({ app, name, failedJobs }, i): MenuItem[] => [
    ...(i ? [{ separator: true }] : []),
    { label: `${name}: limpar o cache`, onClick: () => void onFix(app, 'clear-cache') },
    { label: `${name}: reiniciar as filas`, onClick: () => void onFix(app, 'restart-workers') },
    {
      label: `${name}: reprocessar tarefas com falha`,
      disabled: !failedJobs,
      onClick: () => void onFix(app, 'retry-failed'),
    },
  ]);
  return (
    <Dropdown
      align="end"
      items={items}
      trigger={(props) => (
        <Button variant="outline" {...props} loading={pending}>
          Correções <Icon name="angle-down" aria-hidden />
        </Button>
      )}
    />
  );
}

/** Os avisos de segurança da VPS (acesso, antivírus, cópia do banco, proteção), até alguém marcar como lido. */
function useSecurityNotices(): HealthItem[] {
  const client = useQueryClient();
  const { items } = useOdsNotices();
  const read = async (id: number) => {
    await api.post('/superadmin/odsign/notices/read', { ids: [id] }).catch(() => undefined);
    void client.invalidateQueries({ queryKey: [...ODS_KEY, 'notices'] });
  };
  return items
    .filter((n) => n.type === 'platform.security' && !n.read && ['danger', 'warning'].includes(n.tone))
    .map((n) => ({
      key: `notice:${n.id}`,
      source: 'Servidor',
      label: n.title,
      detail: [n.body, dateTime(n.created_at)].filter(Boolean).join(' · '),
      tone: n.tone as 'danger' | 'warning',
      to: fromOdsign(n.url),
      action: (
        <Button size="sm" variant="ghost" onClick={() => void read(n.id)}>
          Marcar como lido
        </Button>
      ),
    }));
}
