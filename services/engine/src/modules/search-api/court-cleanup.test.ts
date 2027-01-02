/** Limpeza de hora em hora: páginas do DJEN já usadas e números com mais de 2 anos. Banco simulado. */
import { beforeEach, expect, it, vi } from 'vitest';

const removePages = vi.fn();
const removeMinutes = vi.fn();
vi.mock('./engine/server/db', () => {
  const empty = { findMany: async () => [], deleteMany: async () => ({ count: 0 }) };
  return {
    db: {
      $executeRaw: (sql: TemplateStringsArray, limit: number) => removePages(sql.join('?'), limit),
      apiRateMetric: { deleteMany: (args: unknown) => removeMinutes(args) },
      publicLookupEvent: empty, captchaSolve: empty, publicCollection: empty, publicCollectionUse: empty,
    },
  };
});
const { SearchApiService } = await import('./search-api.service');

/** A rotina como o Laravel a chama. */
const cleanup = async () => {
  const handlers: Record<string, () => Promise<unknown>> = {};
  new SearchApiService(
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    { cron: (name: string, _: string, handler: never) => (handlers[name] = handler) } as never,
  );
  await handlers['searchApi.cleanup']();
};

/** Páginas vencidas que ainda estão na tabela. */
let pages = 0;
beforeEach(() => {
  pages = 0;
  removeMinutes.mockReset().mockResolvedValue({ count: 0 });
  removePages.mockReset().mockImplementation(async (_sql: string, limit: number) => {
    const removed = Math.min(limit, pages);
    pages -= removed;
    return removed;
  });
});

it('as páginas já usadas saem em lotes, e só as vencidas há mais de uma hora', async () => {
  pages = 450;
  await cleanup();
  expect(pages).toBe(0);
  expect(removePages).toHaveBeenCalledTimes(3);
  const [sql] = removePages.mock.calls[0];
  expect(sql).toContain('DELETE FROM "ApiRequestLease"');
  expect(sql).toContain(`"expiresAt" < now() - interval '1 hour'`);
});

it('o acúmulo antigo sai aos poucos: cada rodada tem um teto, e a seguinte continua', async () => {
  pages = 12_000;
  await cleanup();
  expect(pages).toBe(2_000);
  await cleanup();
  expect(pages).toBe(0);
});

it('os minutos das fontes do CNJ ficam 2 anos, como os outros números do painel', async () => {
  await cleanup();
  const { minute } = removeMinutes.mock.calls[0][0].where;
  const days = (Date.now() - minute.lt.getTime()) / 86_400_000;
  expect(days).toBeGreaterThanOrEqual(730);
  expect(days).toBeLessThan(731);
});
