import { describe, expect, it } from 'vitest';
import { toAttention, toRelease, toServices } from './data';
import type { PendingItem, Release } from './types';

describe('dados do Orvya nas peças comuns dos dois apps', () => {
  it('a pendência leva só o que a lista mostra, sem os campos a mais da API', () => {
    const pending = {
      kind: 'jobs',
      label: 'Tarefas com falha',
      count: 1,
      detail: 'na fila',
      tone: 'danger',
      link: '/superadmin/system#jobs',
      action: 'retryFailedJobs',
    } as PendingItem;
    expect(toAttention([pending])).toEqual([
      {
        key: 'jobs',
        label: 'Tarefas com falha',
        count: 1,
        detail: 'na fila',
        tone: 'danger',
        to: '/superadmin/system#jobs',
      },
    ]);
  });

  it('os serviços ganham os nomes comuns, e o que o console não conhece fica de fora', () => {
    const services = toServices([
      { key: 'redis', label: 'x', status: 'ok', detail: 'Redis' },
      { key: 'engine', label: 'x', status: 'error', detail: 'sem resposta', link: '/a' },
      { key: 'novo', label: 'x', status: 'ok', detail: '' },
    ]);
    expect(services).toEqual([
      { key: 'cache', tone: 'success', detail: 'Redis', to: undefined },
      { key: 'documents', tone: 'danger', detail: 'sem resposta', to: '/a' },
    ]);
    expect(toServices(undefined)).toEqual([]);
  });

  it('a troca de versão usa a hora em que terminou e, antes disso, a do pedido', () => {
    const release = { status: 'RUNNING', createdAt: '2026-12-31T10:00:00Z', finishedAt: null } as Release;
    expect(toRelease(release)).toMatchObject({ state: 'running', at: '2026-12-31T10:00:00Z' });
    expect(toRelease({ ...release, status: 'SUCCESS', finishedAt: '2026-12-31T10:05:00Z' })).toMatchObject({
      state: 'success',
      at: '2026-12-31T10:05:00Z',
    });
  });
});
