import { useMemo } from 'react';
import { errorMessage } from '@/lib/api';
import type { AttentionItem } from '../blocks/Attention';
import type { RecentError } from '../blocks/errors';
import { integrationName } from '../odsign/integrations/catalog';
import { odsPath } from '../odsign/paths';
import { toOdsAttention, toOdsRelease, toOdsServices, useOdsHome, useOdsSystem } from '../odsign/system/data';
import type { SystemProps } from '../odsign/system/types';
import { toAttention, toRelease, toServices, useDashboard, useSystem } from '../pages/system/data';
import type { Dashboard, SystemData } from '../pages/system/types';
import { systemPath } from '../paths';
import { useSaPerms } from '../ui';
import { appAttention, type HealthItem } from './health';
import { useOdsAvailable, type App } from './shared';

/** Um app no Painel geral: o que há para mostrar dele, ou por que ele não respondeu. */
export interface AppView {
  app: App;
  name: string;
  loading: boolean;
  attention: HealthItem[];
  errors: RecentError[];
  failedJobs: number;
}

/** As pendências do Orvya que são do funcionamento, e não do negócio. */
const RUNNING = ['mail', 'smtp', 'integrations', 'webhooks', 'backup'];
/** Mensagens que não saíram: só o Painel do ODSign as conta. */
const MESSAGES = ['whatsapp_failed', 'sms_failed'];
const list = new Intl.ListFormat('pt-BR');

const view = (
  { app, name }: Pick<AppView, 'app' | 'name'>,
  { loading, down }: { loading: boolean; down: string | null },
  data?: Omit<AppView, 'app' | 'name' | 'loading'>,
): AppView => ({
  app,
  name,
  loading,
  errors: (data?.errors ?? []).map((e) => ({ ...e, source: name })),
  failedJobs: data?.failedJobs ?? 0,
  attention: [
    // A releitura que falha mantém o dado anterior: sem este item, ele diria que está tudo bem.
    ...(down === null
      ? []
      : [
          {
            key: `${app}:down`,
            app,
            source: name,
            label: `${name} sem resposta`,
            detail: down,
            tone: 'danger' as const,
          },
        ]),
    ...(data?.attention ?? []),
  ],
});
const failure = (q: { isError: boolean; error: unknown }) => (q.isError ? errorMessage(q.error) : null);

const ORVYA = { app: 'orvya', name: 'Orvya' } as const;
const ODSIGN = { app: 'odsign', name: 'ODSign' } as const;

function orvyaData(d: Dashboard, s: SystemData) {
  const failing = (d.integrations ?? []).filter((i) => i.status === 'error').map((i) => i.label);
  const services = toServices(d.services);
  const failedJobs = d.pending.find((p) => p.kind === 'jobs')?.count ?? 0;
  const releases = s.releases.map(toRelease);
  return {
    failedJobs,
    errors: s.errors,
    attention: appAttention({
      ...ORVYA,
      system: systemPath(),
      services,
      failedJobs,
      release: releases[0] ?? null,
      debug: s.version.debug && s.version.environment === 'production',
      attention: toAttention(d.pending.filter((p) => RUNNING.includes(p.kind))).map((item) =>
        item.key === 'integrations' && failing.length ? { ...item, detail: list.format(failing) } : item,
      ),
    }),
  };
}

function odsignData({ system: s, failedJobs, proofs }: SystemProps, messages: AttentionItem[]) {
  const failing = s.integrations.filter((i) => i.active && i.ok === false);
  const proofsFailed = proofs.items.filter((p) => p.status === 'failed').length;
  const services = toOdsServices(s);
  const releases = s.releases.map(toOdsRelease);
  return {
    failedJobs: failedJobs.total,
    errors: s.errors,
    attention: appAttention({
      ...ODSIGN,
      system: odsPath.system(),
      services,
      failedJobs: failedJobs.total,
      release: releases[0] ?? null,
      debug: s.details.debug && s.details.environment === 'production',
      attention: [
        ...messages,
        ...(proofsFailed
          ? [
              {
                key: 'proofs',
                label: 'Provas com falha',
                detail: 'carimbo do tempo ou selo de envelopes concluídos',
                count: proofsFailed,
                tone: 'danger' as const,
                to: `${odsPath.system()}#provas`,
              },
            ]
          : []),
        ...(failing.length
          ? [
              {
                key: 'integrations',
                label: 'Integrações com erro',
                detail: list.format(failing.map((i) => integrationName(i.type))),
                count: failing.length,
                tone: 'danger' as const,
                to: odsPath.integrations(),
              },
            ]
          : []),
      ],
    }),
  };
}

/** Os dois apps no mesmo formato. O que falhar num não derruba o outro. */
export function useApps(): AppView[] {
  const { canPlatform } = useSaPerms();
  const dashboard = useDashboard();
  const system = useSystem();
  const ods = useOdsAvailable('system');
  const odsSystem = useOdsSystem(ods.on);
  const home = useOdsHome(ods.on && canPlatform);
  const orvyaDown = failure(dashboard) ?? failure(system);
  const odsignDown = ods.on ? failure(odsSystem) : ods.down;
  const odsignLoading = ods.on ? odsSystem.isPending : ods.connection.isPending;
  return useMemo(() => {
    const orvya = view(
      ORVYA,
      { loading: dashboard.isPending || system.isPending, down: orvyaDown },
      dashboard.data && system.data && orvyaData(dashboard.data, system.data),
    );
    // Desligado ou sem a conta da pessoa, o ODSign não aparece; sem resposta, aparece com o motivo.
    if (!ods.on && !odsignLoading && odsignDown === null) return [orvya];
    const messages = toOdsAttention(home.data?.attention.filter((a) => MESSAGES.includes(a.key)) ?? []);
    return [
      orvya,
      view(
        ODSIGN,
        { loading: odsignLoading, down: odsignDown },
        odsSystem.data && odsignData(odsSystem.data, messages),
      ),
    ];
  }, [
    dashboard.isPending,
    dashboard.data,
    system.isPending,
    system.data,
    orvyaDown,
    ods.on,
    odsignLoading,
    odsignDown,
    odsSystem.data,
    home.data,
  ]);
}
