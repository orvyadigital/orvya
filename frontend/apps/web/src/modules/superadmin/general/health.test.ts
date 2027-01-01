import { describe, expect, it } from 'vitest';
import type { Release } from '../blocks/Releases';
import type { Service } from '../blocks/services';
import type { Resources } from '../pages/system/types';
import { appAttention, serverAttention, type AppHealth } from './health';
import { uptime } from './uptime';

const RESOURCES: Resources = {
  cpu: { percent: 20, load: [0.5, 0.5, 0.5], cores: 4 },
  memory: { percent: 50, usedMb: 4096, totalMb: 8192 },
  disk: { percent: 40, usedGb: 40, totalGb: 100 },
  network: { rxBps: 0, txBps: 0, rxTotal: 0, txTotal: 0, interface: 'eth0', host: true },
  history: [],
};
const server = (patch: Partial<Resources>) =>
  serverAttention({ ...RESOURCES, ...patch }).map(({ key, tone }) => `${key}:${tone}`);

describe('servidor', () => {
  it('só entra na lista quando memória, disco ou processador estão no fim', () => {
    expect(serverAttention(undefined)).toEqual([]);
    expect(server({})).toEqual([]);
    expect(server({ memory: { ...RESOURCES.memory, percent: 80 } })).toEqual(['memory:warning']);
    expect(server({ disk: { ...RESOURCES.disk, percent: 90 } })).toEqual(['disk:danger']);
    // Sem a leitura, não há o que dizer.
    expect(server({ memory: { ...RESOURCES.memory, percent: null } })).toEqual([]);
  });

  it('o processador conta pela carga de 5 minutos, não pelo pico do momento', () => {
    const cpu = (percent: number, load: number[]) => server({ cpu: { ...RESOURCES.cpu, percent, load } });
    expect(cpu(100, [12, 3, 2])).toEqual([]);
    expect(cpu(60, [1, 6, 2])).toEqual(['cpu:warning']);
    expect(cpu(60, [1, 12, 2])).toEqual(['cpu:danger']);
  });

  it('diz há quanto tempo está ligado', () => {
    expect(uptime(null)).toBeNull();
    expect(uptime(90)).toBe('1 min');
    expect(uptime(3_660)).toBe('1 hora e 1 min');
    expect(uptime(86_400)).toBe('1 dia');
    expect(uptime(2 * 86_400 + 3_600)).toBe('2 dias e 1 hora');
  });
});

const service = (key: Service['key'], tone: Service['tone'], detail = ''): Service => ({ key, tone, detail });
const release = (state: Release['state']) =>
  ({ version: '1.0.2', previous: '1.0.1', state, stateLabel: 'Em andamento' }) as Release;
const app = (patch: Partial<AppHealth> = {}): AppHealth => ({
  app: 'odsign',
  name: 'ODSign',
  system: '/superadmin/odsign/system',
  services: [service('api', 'success'), service('queue', 'success')],
  failedJobs: 0,
  attention: [],
  release: null,
  debug: false,
  ...patch,
});
const found = (patch: Partial<AppHealth>) => appAttention(app(patch));

describe('funcionamento de um app', () => {
  it('em ordem, não há nada na lista', () => {
    expect(found({})).toEqual([]);
    expect(found({ release: release('success') })).toEqual([]);
  });

  it('cada problema diz de qual app é, leva à página certa e traz a correção que existe', () => {
    const [queue] = found({ services: [service('queue', 'danger', 'parada há 10 min')] });
    expect(queue).toMatchObject({
      key: 'odsign:queue',
      source: 'ODSign',
      app: 'odsign',
      label: 'Filas com falha',
      detail: 'parada há 10 min',
      tone: 'danger',
      to: '/superadmin/odsign/system',
      fix: 'restart-workers',
    });
    const [jobs] = found({ failedJobs: 3 });
    expect(jobs).toMatchObject({
      label: 'Tarefas com falha',
      count: 3,
      to: '/superadmin/odsign/system#jobs',
      fix: 'retry-failed',
    });
  });

  it('o mesmo problema não aparece duas vezes', () => {
    // A fila em alerta por causa das tarefas com falha: fica só o item das tarefas.
    const labels = found({ failedJobs: 1, services: [service('queue', 'warning')] }).map((i) => i.label);
    expect(labels).toEqual(['Tarefas com falha']);
    // Parada de vez, é outro problema.
    expect(found({ failedJobs: 1, services: [service('queue', 'danger')] })).toHaveLength(2);
    const mail = { key: 'mail', label: 'E-mails com falha', tone: 'danger' as const };
    expect(found({ attention: [mail], services: [service('mail', 'warning')] })).toHaveLength(1);
  });

  it('serviço desligado de propósito não é problema, e manutenção tem nome próprio', () => {
    expect(found({ services: [service('documents', 'off')] })).toEqual([]);
    expect(found({ services: [service('api', 'warning')] })[0].label).toBe('Modo manutenção ativo');
  });

  it('avisa a troca de versão em andamento, a que falhou e a depuração ligada', () => {
    expect(found({ release: release('running') })[0]).toMatchObject({ tone: 'info' });
    expect(found({ release: release('failed') })[0]).toMatchObject({
      tone: 'warning',
      to: '/superadmin/odsign/system?tab=versions',
    });
    expect(found({ debug: true })[0]).toMatchObject({ label: 'Depuração ligada', tone: 'warning' });
  });
});
