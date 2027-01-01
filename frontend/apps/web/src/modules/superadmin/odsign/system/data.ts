import type { AttentionItem } from '../../blocks/Attention';
import type { FailedJob } from '../../blocks/FailedJobs';
import type { Release } from '../../blocks/Releases';
import type { Service } from '../../blocks/services';
import { useOdsPage } from '../client';
import { fromOdsign, odsPath } from '../paths';
import type { OdsAttention, OdsHomeProps } from '../shared/types';
import type {
  HealthCheck,
  FailedJob as OdsJob,
  Release as OdsRelease,
  SystemData,
  SystemProps,
} from './types';

// Os dados do ODSign no formato das peças comuns, com a mesma consulta no Painel geral e no Sistema.

export const useOdsSystem = (enabled = true) =>
  useOdsPage<SystemProps>('/dashboard', undefined, { enabled, refetchInterval: 60_000 });
export const useOdsHome = (enabled = true) =>
  useOdsPage<OdsHomeProps>('', undefined, { enabled, refetchInterval: 60_000 });

/** A máquina e o armazenamento, com o nome que se conhece; o que não está aqui aparece como o servidor o chama. */
const NAMES: Record<string, string> = {
  pgsql: 'PostgreSQL',
  mysql: 'MySQL',
  sqlite: 'SQLite',
  database: 'No banco de dados',
  redis: 'Redis',
  file: 'Em arquivo',
  s3: 'Amazon S3',
  local: 'No servidor',
};
const name = (key?: string) => (key ? (NAMES[key] ?? key) : '');

export function toOdsServices({ health: h, details: d, integrations }: SystemData): Service[] {
  const check = (c: HealthCheck | undefined, detail: string): Pick<Service, 'tone' | 'detail'> =>
    c?.ok === false
      ? { tone: 'danger', detail: c.error ?? 'Sem resposta' }
      : { tone: c?.ok ? 'success' : 'off', detail: c?.ok ? detail : (c?.error ?? 'Sem leitura') };
  const mail = integrations.find((i) => i.type === 'mail');
  const failed = h.queue?.failed ?? 0;
  const queue = check(h.queue, `${h.queue?.pending ?? 0} na fila · ${failed} com falha`);
  return [
    {
      key: 'api',
      tone: d.maintenance ? 'warning' : 'success',
      detail: d.maintenance ? 'Em manutenção' : 'Respondendo',
      to: d.maintenance ? odsPath.settings('maintenance') : null,
    },
    { key: 'database', ...check(h.database, name(h.database?.driver)) },
    { key: 'cache', ...check(h.cache, name(h.cache?.driver)) },
    { key: 'queue', ...queue, tone: queue.tone === 'success' && failed ? 'warning' : queue.tone },
    { key: 'scheduler', ...check(h.scheduler, 'Rodando a cada minuto') },
    {
      key: 'storage',
      ...check(h.storage, name(h.storage?.disk)),
      to: odsPath.integrations({ tab: 's3' }),
    },
    {
      key: 'mail',
      to: odsPath.integrations({ tab: 'mail' }),
      ...(mail?.active
        ? mail.ok === false
          ? { tone: 'danger', detail: mail.last_error ?? 'O último teste falhou' }
          : { tone: 'success', detail: 'Servidor definido no painel' }
        : mail?.env
          ? { tone: 'success', detail: 'Servidor definido no .env' }
          : { tone: 'off', detail: 'Não configurado' }),
    },
    {
      key: 'documents',
      tone: d.qpdf ? 'success' : 'danger',
      detail: `Leitura de PDF${d.qpdf ? '' : ' indisponível'} · conversão de Word${d.gotenberg ? '' : ' não configurada'}`,
    },
  ];
}

export const toOdsAttention = (attention: OdsAttention[]): AttentionItem[] =>
  attention.map(({ key, label, count, detail, href, tone }) => ({
    key,
    label,
    count,
    detail,
    tone,
    to: fromOdsign(href),
  }));

export const activeRelease = (releases: OdsRelease[]) =>
  releases.find((r) => r.status === 'pending' || r.status === 'running') ?? null;

export const toOdsRelease = (r: OdsRelease): Release => ({
  id: String(r.id),
  version: r.version,
  previous: r.previous_version,
  notes: r.notes,
  changes: r.changes ?? [],
  state: r.status,
  stateLabel: r.status_label,
  log: r.log,
  requestedBy: r.requested_by,
  at: r.finished_at ?? r.created_at,
});

export const toOdsJob = (j: OdsJob): FailedJob => ({
  id: j.uuid,
  name: j.job,
  queue: j.queue,
  error: j.error,
  at: j.failed_at,
});

/** As ações do sistema, sem as da manutenção, que ficam em Configurações como no Orvya. */
export const systemActions = (actions: Record<string, string>) =>
  Object.entries(actions)
    .filter(([key]) => !key.startsWith('maintenance'))
    .map(([key, label]) => ({ key, label }));
