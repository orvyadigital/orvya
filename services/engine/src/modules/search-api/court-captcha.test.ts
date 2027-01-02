/** Espera da resolução do CAPTCHA, com o provedor e o banco simulados. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { CAPTCHA_TIMING, twoCaptchaSolver } from './engine/server/publicCourts/captcha';

const { update } = vi.hoisted(() => ({ update: vi.fn() }));
vi.mock('./engine/server/db', () => ({ db: { captchaSolve: { create: async () => ({ id: 'resolucao' }), update } } }));
vi.mock('./engine/server/heartbeat', () => ({ reportService: vi.fn() }));
CAPTCHA_TIMING.pollMs = 0;

const reply = (body: object) => new Response(JSON.stringify({ errorId: 0, ...body }));
const offline = new TypeError('fetch failed');
const solve = (signal?: AbortSignal) =>
  twoCaptchaSolver('chave', { signal }).solve({ kind: 'TURNSTILE', siteKey: 'site' }, { court: 'TJSP', pageUrl: 'https://tribunal.test' });
/** O que ficou gravado da resolução no fim. */
const saved = () => update.mock.calls.at(-1)?.[0].data;

const provider = vi.fn();
beforeEach(() => {
  update.mockReset().mockResolvedValue({});
  provider.mockReset().mockResolvedValueOnce(reply({ taskId: 7 }));
  vi.stubGlobal('fetch', provider);
});
afterEach(() => vi.unstubAllGlobals());

it('a oscilação da rede na espera não perde a tarefa já cobrada', async () => {
  provider
    .mockRejectedValueOnce(offline)
    .mockResolvedValueOnce(reply({ status: 'processing' }))
    .mockRejectedValueOnce(offline)
    .mockResolvedValueOnce(reply({ status: 'ready', cost: '0.00145', solution: { token: 'codigo' } }));
  await expect(solve()).resolves.toMatchObject({ value: 'codigo', taskId: '7' });
  expect(saved()).toMatchObject({ status: 'SOLVED', taskId: '7' });
});

it('com a rede fora, a espera acaba e a tarefa fica para conferir; cancelada, acaba na hora', async () => {
  provider.mockRejectedValue(offline);
  await expect(solve()).rejects.toMatchObject({ code: 'NETWORK' });
  expect(provider).toHaveBeenCalledTimes(5);
  expect(saved()).toMatchObject({ status: 'UNKNOWN', errorCode: 'NETWORK', taskId: '7' });

  const canceled = new AbortController();
  provider.mockReset().mockResolvedValueOnce(reply({ taskId: 8 })).mockImplementation(async () => {
    canceled.abort();
    throw offline;
  });
  await expect(solve(canceled.signal)).rejects.toThrow();
  expect(provider).toHaveBeenCalledTimes(2);
});
