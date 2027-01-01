import type { AttentionItem } from '../blocks/Attention';
import type { Release } from '../blocks/Releases';
import { SERVICES, type Service, type ServiceKey } from '../blocks/services';
import type { Resources } from '../pages/system/types';
import type { App } from './shared';

// O que o Painel geral considera problema no servidor e nos dois apps. Só funcionamento: o que é do negócio de cada um
// (cobranças, testes acabando, limites) fica no Painel dele.

/** O que se corrige sem sair do Painel. */
export type Fix = 'retry-failed' | 'restart-workers';
export interface HealthItem extends AttentionItem {
  source: string;
  fix?: Fix;
  app?: App;
}

/** O funcionamento de um app, no mesmo formato para os dois. */
export interface AppHealth {
  app: App;
  name: string;
  /** Página Sistema dele. */
  system: string;
  services: Service[];
  failedJobs: number;
  /** O que o app já conta do jeito dele: mensagens, provas e integrações com falha. */
  attention: AttentionItem[];
  release: Release | null;
  /** Depuração ligada fora do ambiente de teste. */
  debug: boolean;
}

const pct = (n: number) => `${n.toLocaleString('pt-BR', { maximumFractionDigits: 0 })}%`;
const num = (n: number) => n.toLocaleString('pt-BR', { maximumFractionDigits: 1 });

/** Memória e disco no fim, ou o processador sem dar conta há minutos: um pico passageiro não entra. */
export function serverAttention(r: Resources | undefined): HealthItem[] {
  if (!r) return [];
  const items: HealthItem[] = [];
  const usage = (key: string, label: string, percent: number | null, detail: string) => {
    if (percent === null || percent < 80) return;
    items.push({
      key,
      source: 'Servidor',
      label: `${label} em ${pct(percent)}`,
      detail,
      tone: percent >= 90 ? 'danger' : 'warning',
    });
  };
  const { memory: m, disk: d, cpu } = r;
  usage(
    'memory',
    'Memória',
    m.percent,
    `${num((m.usedMb ?? 0) / 1024)} de ${num((m.totalMb ?? 0) / 1024)} GB em uso`,
  );
  usage('disk', 'Disco', d.percent, `${num(d.usedGb ?? 0)} de ${num(d.totalGb ?? 0)} GB em uso`);
  // A carga média de 5 minutos por núcleo: acima de 1,5, há tarefa esperando a vez.
  const load = cpu.load?.[1];
  if (load && cpu.cores && load / cpu.cores >= 1.5)
    items.push({
      key: 'cpu',
      source: 'Servidor',
      label: 'Processador sobrecarregado',
      detail: `Carga de ${num(load)} para ${cpu.cores} vCPUs nos últimos 5 minutos`,
      tone: load / cpu.cores >= 3 ? 'danger' : 'warning',
    });
  return items;
}

/** Aviso de um serviço que o app já detalha por outro item: não conta duas vezes. */
const COVERED: Partial<Record<ServiceKey, string[]>> = { queue: ['jobs'], mail: ['mail', 'smtp'] };

export function appAttention(a: AppHealth): HealthItem[] {
  const items: HealthItem[] = [];
  const add = (key: string, item: Omit<HealthItem, 'key' | 'source' | 'app'>) =>
    items.push({ ...item, key: `${a.app}:${key}`, source: a.name, app: a.app });
  const covered = new Set([...a.attention.map((x) => x.key), ...(a.failedJobs ? ['jobs'] : [])]);
  for (const s of a.services) {
    if (s.tone !== 'danger' && s.tone !== 'warning') continue;
    if (s.tone === 'warning' && COVERED[s.key]?.some((key) => covered.has(key))) continue;
    add(s.key, {
      label:
        s.key === 'api' && s.tone === 'warning'
          ? 'Modo manutenção ativo'
          : `${SERVICES[s.key]} com ${s.tone === 'danger' ? 'falha' : 'aviso'}`,
      detail: s.detail,
      tone: s.tone,
      to: s.to ?? a.system,
      fix: s.key === 'queue' ? 'restart-workers' : undefined,
    });
  }
  if (a.failedJobs)
    add('jobs', {
      label: 'Tarefas com falha',
      detail: 'na fila, para reprocessar ou descartar',
      count: a.failedJobs,
      tone: 'danger',
      to: `${a.system}#jobs`,
      fix: 'retry-failed',
    });
  for (const { key, ...item } of a.attention) add(key, item);
  if (a.debug)
    add('debug', {
      label: 'Depuração ligada',
      detail: 'Os erros mostram detalhes internos a quem usa o app',
      tone: 'warning',
      to: a.system,
    });
  const r = a.release;
  if (r?.state === 'pending' || r?.state === 'running')
    add('release', {
      label: 'Troca de versão em andamento',
      detail: `${r.previous ?? '—'} → ${r.version} · ${r.stateLabel}`,
      tone: 'info',
      to: a.system,
    });
  if (r?.state === 'failed')
    add('release', {
      label: 'A última troca de versão falhou',
      detail: `Versão ${r.version}: o app continua na anterior`,
      tone: 'warning',
      to: `${a.system}?tab=versions`,
    });
  return items;
}
