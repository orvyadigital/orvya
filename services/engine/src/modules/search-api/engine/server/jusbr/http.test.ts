import { beforeEach, describe, expect, it, vi } from 'vitest';
import { JusbrError } from './errors';
import { jusbrGet } from './http';

const { taken, token, request, rotation } = vi.hoisted(() => ({
  taken: new Set<string>(),
  token: vi.fn(),
  request: vi.fn(),
  rotation: { lanes: [] as number[] },
}));

vi.mock('./config', () => ({ getJusbrConfig: async () => ({ enabled: true, account: {}, pace: 'CONSERVATIVE' }) }));
vi.mock('./session', async (original) => ({
  ...(await original<typeof import('./session')>()),
  getAccessToken: token,
  jusbrLaneIds: async () => rotation.lanes,
  noteJusbrSuccess: async () => {},
}));
vi.mock('../cnj/rate-limiter', async (original) => ({
  ...(await original<typeof import('../cnj/rate-limiter')>()),
  cnjRequest: request,
}));
vi.mock('../operationLease', () => ({
  withOperationLease: async (name: string, options: { busy: () => Error }, task: () => Promise<unknown>) => {
    if (taken.has(name)) throw options.busy();
    return task();
  },
}));

const read = () => jusbrGet('/v2/processos', {}, { priority: 'HIGH', waitPause: false });
/** Sessões que a consulta tentou, na ordem. */
const tried = () => token.mock.calls.map(([options]) => (options as { lane: number }).lane);
const waitingLogin = (...lanes: number[]) =>
  token.mockImplementation(async ({ lane }: { lane: number }) => {
    if (lanes.includes(lane)) throw new JusbrError('LOGIN_COOLDOWN', undefined, 600_000);
    return { token: `sessao-${lane}`, lane };
  });

beforeEach(() => {
  taken.clear();
  token.mockReset();
  request.mockReset().mockResolvedValue({ status: 200 });
});

describe('revezamento das contas do JUS.BR', () => {
  it('com a conexão 1 à espera de login, a consulta segue pela conexão 2', async () => {
    rotation.lanes = [0, 10, 1, 11];
    waitingLogin(0, 1);
    await expect(read()).resolves.toMatchObject({ status: 200 });
    expect(tried()).toEqual([0, 10]);

    taken.add('jusbr-session-10');
    token.mockClear();
    await read();
    expect(tried()).toEqual([0, 11]);
  });

  it('com as duas à espera, o erro sai na hora e nenhuma outra sessão tenta login', async () => {
    rotation.lanes = [10, 0, 11, 1];
    waitingLogin(0, 1, 10, 11);
    await expect(read()).rejects.toMatchObject({ code: 'LOGIN_COOLDOWN' });
    expect(tried()).toEqual([10, 0]);
    expect(request).not.toHaveBeenCalled();
  });

  it('com uma conexão só, a espera dela é o erro da consulta', async () => {
    rotation.lanes = [0, 1];
    waitingLogin(0);
    await expect(read()).rejects.toMatchObject({ code: 'LOGIN_COOLDOWN' });
    expect(tried()).toEqual([0]);
  });
});
