import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Ctx } from '../../core/context';
import type { OabSearchGaps } from '../matters/court-data.provider';
import { DjenError, forEachCommunicationPage, type DjenCommunication } from './engine/server/cnj/djen';
import { JusbrError } from './engine/server/jusbr/errors';

const searchProcesses = vi.fn();
const jusbr = { enabled: true, account: 'conta' as string | null, dailyQuotaOffice: 0, dailyQuotaGlobal: 0 };
vi.mock('./engine/server/cnj/djen', async (original) => ({
  ...(await original<typeof import('./engine/server/cnj/djen')>()),
  forEachCommunicationPage: vi.fn(),
}));
vi.mock('./engine/server/integrationConfig', () => ({ getIntegration: vi.fn(async () => ({ enabled: false, secrets: {} })) }));
vi.mock('./engine/server/publicCourts/config', () => ({ getPublicCourtConfig: vi.fn(async () => ({ enabled: false })) }));
vi.mock('./engine/server/jusbr/config', () => ({ getJusbrConfig: vi.fn(async () => jusbr) }));
vi.mock('./engine/server/jusbr/client', () => ({ searchProcesses: (...args: unknown[]) => searchProcesses(...args) }));

const { RealCourtDataProvider } = await import('./court-data.provider');

const BOTH = '00000010120268260001';
const ONE = '00000020220268260002';
const communication = (number: string, recipients: DjenCommunication['recipients']): DjenCommunication => ({
  id: Number(number.slice(0, 7)), hash: 'fixture', availableAt: '2026-11-03', court: 'TJSP', communicationType: 'Intimação', documentType: null,
  organ: '1ª Vara', organId: null, text: '', processNumber: number, processNumberMasked: number,
  className: 'Procedimento comum', classCode: null, numeroComunicacao: null, medium: 'D', link: null,
  active: true, canceled: false, cancelReason: null, recipients, lawyers: [],
});
const parties = [{ nome: 'Autora', polo: 'A' }, { nome: 'Réu', polo: 'P' }];
const prisma = {
  admin: {
    publicCollectionUse: { deleteMany: vi.fn() },
    $transaction: async (work: (client: unknown) => unknown) =>
      work({ $executeRaw: vi.fn(), publicCollectionUse: { count: async () => 0, create: async () => ({ id: 'uso' }) } }),
  },
};
const provider = new RealCourtDataProvider(prisma as never, {} as never);
const empty = { rows: [], total: 0, hidden: 0, cursor: null, pagination: { rawCount: 0, invalidCursor: false, unknownSecrecy: 0 } };
const row = (digits: string, lastMovementAt: string | null, poles: string[]) => ({
  digits, number: digits, court: { acronym: 'TJSP' }, degree: 'G1', classe: null, division: null, subjects: [], claimAmount: null,
  distributedAt: null, filedAt: null, lastMovementAt, parties: poles.map((pole) => ({ name: `Parte ${pole}`, role: null, pole })),
});
const listed = (...rows: ReturnType<typeof row>[]) => ({ ...empty, rows, pagination: { ...empty.pagination, rawCount: rows.length } });

async function search(since: Date | null = null) {
  const gaps: OabSearchGaps[] = [];
  const results = await Ctx.run({ requestId: 'test', tenantId: 'office' } as never, () =>
    provider.searchByOab('123456', 'SP', null, since, { idempotencyKey: 'gaps', onAccepted: async () => {}, onGaps: (value) => gaps.push(value) }),
  );
  return { gaps, numbers: results.map((item) => item.cnjNumber) };
}

beforeEach(() => {
  jusbr.account = 'conta';
  searchProcesses.mockReset().mockResolvedValue(empty);
  vi.mocked(forEachCommunicationPage).mockReset().mockImplementation(async (_query, _options, page) => {
    await page([communication(BOTH, parties)]);
  });
});
afterEach(() => vi.useRealTimers());

describe('busca por OAB: o que ficou de fora', () => {
  it('leitura inteira: nada a avisar', async () => {
    expect(await search()).toEqual({ gaps: [], numbers: [BOTH] });
  });

  it('a fonte desligada na plataforma não é falha da busca', async () => {
    jusbr.account = null;
    expect((await search()).gaps).toEqual([]);
  });

  it('a falha do JUS.BR na lista deixa a busca incompleta, com o que o DJEN achou', async () => {
    searchProcesses.mockRejectedValue(new JusbrError('UNAVAILABLE'));
    expect(await search()).toEqual({ gaps: [{ incomplete: true, withoutParties: [] }], numbers: [BOTH] });
  });

  it('o prazo da leitura do DJEN deixa a busca incompleta', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.mocked(forEachCommunicationPage).mockImplementation(async (_query, options, page) => {
      await page([communication(BOTH, parties)]);
      vi.setSystemTime(Date.now() + 48 * 60_000);
      await options.beforeRequest?.();
    });
    expect((await search()).gaps).toEqual([{ incomplete: true, withoutParties: [] }]);
  });

  it('a lista do JUS.BR que para no prazo com páginas por ler também', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    searchProcesses.mockImplementation(async () => {
      vi.setSystemTime(Date.now() + 48 * 60_000);
      return { ...empty, cursor: 'proxima', pagination: { ...empty.pagination, rawCount: 100 } };
    });
    expect((await search()).gaps).toEqual([{ incomplete: true, withoutParties: [] }]);
  });

  it('na releitura, o processo que chega atrasado ao JUS.BR sai sem gastar outra consulta', async () => {
    const late = '00000030320268260003', undated = '00000040420268260004';
    searchProcesses.mockResolvedValue(listed(
      row(late, '2026-10-30T10:00', ['ACTIVE', 'PASSIVE']), row(undated, null, ['ACTIVE', 'PASSIVE']), row(ONE, '2026-10-30T10:00', ['ACTIVE']),
    ));
    expect(await search(new Date('2026-11-01T12:00:00Z'))).toEqual({ gaps: [{ incomplete: false, withoutParties: [ONE] }], numbers: [late, undated, BOTH] });
    expect(searchProcesses).toHaveBeenCalledTimes(1);
  });

  it('com a lista do JUS.BR lida, a queda do DJEN não a gasta de novo: ele tem outra chance e, sem ele, a busca termina em parte', async () => {
    const number = '00000030320268260003';
    const djen = vi.mocked(forEachCommunicationPage);
    searchProcesses.mockResolvedValue(listed(row(number, null, ['ACTIVE', 'PASSIVE'])));
    djen.mockRejectedValue(new DjenError('CIRCUIT_OPEN'));
    expect(await search()).toEqual({ gaps: [{ incomplete: true, withoutParties: [] }], numbers: [number] });
    expect([djen.mock.calls.length, searchProcesses.mock.calls.length]).toEqual([2, 1]);

    djen.mockReset().mockRejectedValueOnce(new DjenError('PAUSED')).mockImplementation(async (_query, _options, page) => page([communication(BOTH, parties)]));
    expect(await search()).toEqual({ gaps: [], numbers: [number, BOTH] });

    // Sem nada do JUS.BR, a busca volta à fila.
    searchProcesses.mockResolvedValue(empty);
    djen.mockReset().mockRejectedValue(new DjenError('UNAVAILABLE'));
    await expect(search()).rejects.toMatchObject({ code: 'UPSTREAM_ERROR' });
  });

  it('informa o processo achado sem as duas partes', async () => {
    vi.mocked(forEachCommunicationPage).mockImplementation(async (_query, _options, page) => {
      await page([communication(BOTH, parties), communication(ONE, [parties[0]])]);
    });
    expect(await search()).toEqual({ gaps: [{ incomplete: false, withoutParties: [ONE] }], numbers: [BOTH] });
  });
});
