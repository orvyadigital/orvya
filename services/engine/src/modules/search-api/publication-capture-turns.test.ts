import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { PrismaService } from '../../core/prisma.service';
import { DjenPublicationProvider } from './djen.provider';
import { DjenError, forEachCommunicationPage } from './engine/server/cnj/djen';
import { captureHarness, captureSearch } from './lote03-captura-harness';
import type { SearchApiService } from './search-api.service';

vi.mock('./engine/server/operationLease', () => ({
  withOperationLease: async (_name: string, _options: unknown, task: (lease: unknown) => Promise<unknown>) => task({}),
}));
vi.mock('../publications/publications.service', () => ({ linkPublicationsToMatters: vi.fn(async () => 0) }));
vi.mock('./engine/server/cnj/djen', async (original) => ({
  ...(await original<typeof import('./engine/server/cnj/djen')>()),
  forEachCommunicationPage: vi.fn(async () => {}),
}));

const START = new Date('2026-12-16T11:00:00Z');
const MINUTE = 60_000;
/** Dias seguidos, a partir de 01/10/2026. */
const DAYS = Array.from({ length: 60 }, (_, i) => new Date(Date.UTC(2026, 9, 1 + i)).toISOString().slice(0, 10));

beforeEach(() => vi.useFakeTimers({ now: START, toFake: ['Date'] }));
afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});

/** DJEN com uma página por dia, de um minuto cada: lê só os dias que faltam, como o provedor de verdade. */
function djen(daysOf: (id: string) => string[], beforeDay: (id: string, day: string) => void = () => {}) {
  const read: string[] = [];
  const fetchNew: DjenPublicationProvider['fetchNew'] = async (search, _since, hooks = {}) => {
    for (const day of daysOf(search.id).filter((d) => d > (hooks.through?.['*'] ?? ''))) {
      await hooks.beforePage?.();
      beforeDay(search.id, day);
      vi.setSystemTime(Date.now() + MINUTE);
      read.push(`${search.id} ${day}`);
      await hooks.onPage?.([
        { publishedAt: new Date(`${day}T15:00:00Z`), journal: 'TJSP', content: 'Intimação', cnjNumber: null, externalId: `${search.id}-${day}` },
      ]);
      await hooks.onPart?.('*', day, false);
    }
    return [];
  };
  return { fetchNew, read };
}

it('pesquisa com publicações demais dá a vez às outras e termina depois, sem reler o que já gravou', async () => {
  const { fetchNew, read } = djen((id) => (id === 'a' ? DAYS.slice(0, 12) : DAYS.slice(0, 1)));
  const searches = ['a', 'b', 'c'].map((id) => captureSearch(id));
  const { service, table, readings } = captureHarness(searches, fetchNew);
  expect(await service.capture()).toEqual({ searches: 3, added: 14, synced: ['b', 'c', 'a'], failed: [] });
  expect(read.map((page) => page[0]).join('')).toBe('aaaaabcaaaaaaa');
  expect(table.size).toBe(14);
  // A marca é o começo da leitura: o que o DJEN disponibilizou durante ela entra na releitura dos últimos dias.
  expect(searches[0].lastSyncAt).toEqual(START);
  expect(readings.size).toBe(0);
});

it('a leitura que falha no meio guarda o que leu e, depois das outras, continua do dia em que parou', async () => {
  let down = true;
  const { fetchNew, read } = djen(
    (id) => (id === 'a' ? DAYS.slice(0, 3) : DAYS.slice(0, 1)),
    (id, day) => {
      if (down && id === 'a' && day === DAYS[2]) throw new DjenError('UNAVAILABLE');
    },
  );
  const fresh = captureSearch('a', { lastSyncAt: null });
  const { service, table } = captureHarness([fresh, captureSearch('b')], fetchNew);
  expect(await service.capture()).toEqual({ searches: 2, added: 3, synced: ['b'], failed: ['a'] });
  expect([...table.keys()]).toEqual([`djen_t1:a-${DAYS[0]}`, `djen_t1:a-${DAYS[1]}`, `djen_t1:b-${DAYS[0]}`]);
  expect(fresh.lastSyncAt).toBeNull();

  down = false;
  read.length = 0;
  expect(await service.capture()).toMatchObject({ synced: ['b', 'a'], failed: [] });
  expect(read).toEqual([`b ${DAYS[0]}`, `a ${DAYS[2]}`]);
  expect(fresh.lastSyncAt).toEqual(START);
});

it('termos trocados no meio: a leitura recomeça', async () => {
  let down = true;
  const { fetchNew, read } = djen(
    () => DAYS.slice(0, 2),
    (_id, day) => {
      if (down && day === DAYS[1]) throw new DjenError('UNAVAILABLE');
    },
  );
  const search = captureSearch('a');
  const { service } = captureHarness([search], fetchNew);
  await service.capture();
  down = false;
  read.length = 0;
  search.name = 'Outro nome';
  await service.capture();
  expect(read).toEqual([`a ${DAYS[0]}`, `a ${DAYS[1]}`]);
});

it('a vez fica marcada antes da leitura: a pesquisa que derruba o serviço volta depois das outras', async () => {
  const order: string[] = [];
  let left: [string, unknown][] = [];
  const { service, readings } = captureHarness([captureSearch('a', { lastSyncAt: null }), captureSearch('b')], async (search) => {
    order.push(search.id);
    if (search.id === 'a') left = [...readings];
    return [];
  });
  await service.capture();
  // O que ficaria no banco se o serviço caísse durante a leitura de "a".
  for (const [key, value] of left) readings.set(key, value);
  order.length = 0;
  await service.capture();
  expect(order).toEqual(['b', 'a']);
});

it('pesquisa desativada no meio para ali, sem contar como lida nem como falha', async () => {
  const search = captureSearch('a');
  const { fetchNew, read } = djen(
    () => DAYS.slice(0, 4),
    (_id, day) => {
      if (day === DAYS[1]) search.isActive = false;
    },
  );
  const { service, table } = captureHarness([search], fetchNew);
  expect(await service.capture()).toEqual({ searches: 1, added: 1, synced: [], failed: [] });
  expect(read).toHaveLength(2);
  expect(table.size).toBe(1);
});

it('leitura que continua na próxima rodada não é falha; passado um dia sem terminar, é', async () => {
  const { fetchNew } = djen(() => DAYS);
  const { service } = captureHarness([captureSearch('a')], fetchNew);
  expect(await service.capture()).toEqual({ searches: 1, added: 20, synced: [], failed: [] });
  vi.setSystemTime(START.getTime() + 25 * 60 * MINUTE);
  expect(await service.capture()).toEqual({ searches: 1, added: 20, synced: [], failed: ['a'] });
  expect(await service.capture()).toEqual({ searches: 1, added: 20, synced: ['a'], failed: [] });
});

it('dia acima do teto do DJEN: a leitura vai até o fim, e a pesquisa aparece com falha', async () => {
  const search = captureSearch('a');
  const { service } = captureHarness([search], async (_search, _since, hooks) => {
    await hooks?.onPart?.('TJSP', DAYS[0], true);
    await hooks?.onPart?.('*', DAYS[1], false);
    return [];
  });
  expect(await service.capture()).toMatchObject({ synced: [], failed: ['a'] });
  expect(search.lastSyncAt).toEqual(START);
});

it('o provedor continua cada tribunal do dia seguinte ao último lido e pula o que já foi lido até hoje', async () => {
  const court = { findMany: async () => [{ code: 'TJSP' }, { code: 'STJ' }, { code: 'TST' }] };
  const provider = new DjenPublicationProvider({} as SearchApiService, { admin: { court } } as unknown as PrismaService);
  await provider.fetchNew(
    { id: 's', kind: 'DIARIO', personKind: 'PJ', name: 'Banco', oabNumber: null, oabUf: null, scope: 'ONE_STATE', states: [] },
    new Date('2026-12-01T15:00:00Z'),
    { through: { TJSP: '2026-12-10', STJ: '2026-12-16' } },
  );
  expect(vi.mocked(forEachCommunicationPage).mock.calls.map(([query]) => query)).toEqual([
    { nomeParte: 'Banco', siglaTribunal: 'TJSP', dataDisponibilizacaoInicio: '2026-12-11', dataDisponibilizacaoFim: '2026-12-16' },
    { nomeParte: 'Banco', siglaTribunal: 'TST', dataDisponibilizacaoInicio: '2026-12-01', dataDisponibilizacaoFim: '2026-12-16' },
  ]);
});
