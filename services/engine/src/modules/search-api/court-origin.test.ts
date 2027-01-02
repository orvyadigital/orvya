/** Recurso em tribunal superior, que é publicado com o número da origem. DJEN, tribunais, JUS.BR e banco simulados. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Ctx } from '../../core/context';
import { forEachCommunicationPage, type DjenCommunication } from './engine/server/cnj/djen';
import { PublicCourtError } from './engine/server/publicCourts/types';

const queryPublicCourt = vi.fn();
const searchProcesses = vi.fn();
vi.mock('./engine/server/cnj/djen', async (original) => ({
  ...(await original<typeof import('./engine/server/cnj/djen')>()),
  forEachCommunicationPage: vi.fn(),
}));
vi.mock('./engine/server/integrationConfig', () => ({ getIntegration: vi.fn(async () => ({ enabled: true, secrets: {} })) }));
vi.mock('./engine/server/publicCourts/config', () => ({ getPublicCourtConfig: vi.fn(async () => ({ enabled: true })) }));
vi.mock('./engine/server/publicCourts/service', () => ({ queryPublicCourt: (...args: unknown[]) => queryPublicCourt(...args) }));
vi.mock('./engine/server/jusbr/config', () => ({
  getJusbrConfig: vi.fn(async () => ({ enabled: true, account: 'conta', dailyQuotaOffice: 0, dailyQuotaGlobal: 0 })),
}));
vi.mock('./engine/server/jusbr/client', () => ({ searchProcesses: (...args: unknown[]) => searchProcesses(...args) }));

const { RealCourtDataProvider } = await import('./court-data.provider');

/** Números do TJSP (8.26) e do próprio STJ (3.00). */
const CNJ = '10001230620228260100';
const OWN = '00000012020263000000';
const communication = (extra: Partial<DjenCommunication> = {}): DjenCommunication => ({
  id: 1, hash: 'fixture', availableAt: '2026-11-03', court: 'TJSP', communicationType: 'Intimação', documentType: null,
  organ: '1ª Vara Cível', organId: null, text: '', processNumber: CNJ, processNumberMasked: CNJ,
  className: 'Procedimento comum', classCode: null, numeroComunicacao: null, medium: 'D', link: null,
  active: true, canceled: false, canceledAt: null, cancelReason: null,
  recipients: [{ nome: 'Autora', polo: 'A' }, { nome: 'Réu', polo: 'P' }], lawyers: [], ...extra,
});
const appeal = (extra: Partial<DjenCommunication> = {}) =>
  communication({ id: 2, court: 'STJ', organ: 'Terceira Turma', className: 'Recurso especial', ...extra });

/** Processo como o conector consultado o mostra. */
const read = (digits: string, { court }: { court: string }) => ({
  ok: true, court, eventId: null, captcha: 'NONE', collectedAt: new Date('2026-12-20T12:00:00Z'),
  process: {
    court, system: court === 'STJ' ? 'STJ' : 'ESAJ', number: digits, digits, filedAt: null, status: null, division: `Juízo do ${court}`,
    judge: null, classe: `Classe do ${court}`, subjects: [], parties: [], claimAmount: null, movementsComplete: true,
    movements: [{ key: `${court}:1`, at: '2026-12-10T10:00', description: 'Conclusos', detail: null, sequence: 1 }],
    ...(court === 'STJ' ? { grade: 'SUP' } : {}),
  },
});
const page = (rows: unknown[] = []) => ({
  rows, total: rows.length, hidden: 0, cursor: null, pagination: { rawCount: rows.length, invalidCursor: false, unknownSecrecy: 0 },
});
const prisma = {
  admin: {
    publicCollectionUse: { deleteMany: vi.fn() },
    $transaction: async (work: (client: unknown) => unknown) =>
      work({ $executeRaw: vi.fn(), publicCollectionUse: { count: async () => 0, create: async () => ({ id: 'uso' }) } }),
  },
};
const provider = new RealCourtDataProvider(prisma as never, {} as never);
const run = <T,>(work: () => Promise<T>) => Ctx.run({ requestId: 'test', tenantId: 'office' } as never, work);
const byOab = (court: string | null = null) =>
  run(() => provider.searchByOab('123456', 'SP', court, null, { idempotencyKey: 'origem', onAccepted: async () => {} }));
const published = (...items: DjenCommunication[]) =>
  vi.mocked(forEachCommunicationPage).mockImplementation(async (_query, _options, onPage) => {
    await onPage(items);
  });
const consulted = () => queryPublicCourt.mock.calls.map(([, context]) => context.court);

beforeEach(() => {
  vi.mocked(forEachCommunicationPage).mockReset();
  queryPublicCourt.mockReset().mockImplementation(async (digits, context) => read(digits, context));
  searchProcesses.mockReset().mockResolvedValue(page());
});

describe('busca pelo número, sem tribunal escolhido', () => {
  it('com a publicação do superior primeiro, a consulta, a capa e os andamentos são da origem', async () => {
    published(appeal(), communication());
    const found = await run(() => provider.searchByCnj(CNJ));
    expect(consulted()).toEqual(['TJSP']);
    expect(found).toMatchObject({
      courtCode: 'TJSP', instance: 'FIRST', actionType: 'Procedimento comum', courtBranch: '1ª Vara Cível', movements: [{ source: 'TJSP' }],
    });
  });

  it('só com a publicação do superior, a origem completa a vara e a classe', async () => {
    published(appeal());
    const found = await run(() => provider.searchByCnj(CNJ));
    expect(consulted()).toEqual(['TJSP']);
    expect(found).toMatchObject({ courtCode: 'TJSP', instance: 'FIRST', actionType: 'Classe do TJSP', courtBranch: 'Juízo do TJSP' });
  });

  it('sem nenhuma fonte para completar, fica o tribunal do número e as partes, sem a turma do recurso', async () => {
    published(appeal());
    queryPublicCourt.mockResolvedValue({ ok: false, court: 'TJSP', error: new PublicCourtError('UNAVAILABLE'), eventId: null, captcha: 'NONE' });
    const found = await run(() => provider.searchByCnj(CNJ));
    expect(found).toMatchObject({ courtCode: 'TJSP', instance: 'FIRST', actionType: '', courtBranch: '' });
    expect(found!.parties.map((party) => party.name)).toEqual(['Autora', 'Réu']);
  });

  it('a ação do próprio superior fica com a capa da publicação', async () => {
    published(appeal({ processNumber: OWN, processNumberMasked: OWN }));
    const found = await run(() => provider.searchByCnj(OWN));
    expect(consulted()).toEqual(['STJ']);
    expect(found).toMatchObject({ courtCode: 'STJ', instance: 'SUPERIOR', actionType: 'Recurso especial', courtBranch: 'Terceira Turma' });
  });
});

it('o superior escolhido pela pessoa continua sendo a fonte', async () => {
  published(appeal(), communication());
  const found = await run(() => provider.searchByCnj(CNJ, 'STJ'));
  expect(consulted()).toEqual(['STJ']);
  expect(found).toMatchObject({ courtCode: 'STJ', instance: 'SUPERIOR', courtBranch: 'Terceira Turma' });
});

describe('busca por OAB', () => {
  it('o processo achado só na publicação do superior sai com o tribunal do número', async () => {
    published(appeal());
    expect(await byOab()).toMatchObject([{ courtCode: 'TJSP', instance: 'FIRST', actionType: '', courtBranch: '' }]);
    expect(await byOab('STJ')).toMatchObject([{ courtCode: 'STJ', courtBranch: 'Terceira Turma' }]);
  });

  /** Linha do JUS.BR que só tem a tramitação do recurso. */
  const jusbrAppeal = (...parties: [string, string][]) => ({
    number: CNJ, digits: CNJ, court: { acronym: 'STJ', name: null, jtr: null, segment: null }, degree: 'SUP', filedAt: null, distributedAt: null,
    lastMovementAt: '2026-12-01T10:00', lastMovement: null, classe: { code: null, name: 'Recurso especial' }, subjects: [],
    division: { id: null, name: 'Terceira Turma' }, claimAmount: null, phases: 1,
    parties: parties.map(([name, pole]) => ({ name, pole, role: null, kind: null, document: null, lawyers: [] })),
  });

  it('sem as duas partes, o complemento lê a origem, mesmo com o JUS.BR no superior', async () => {
    searchProcesses.mockResolvedValue(page([jusbrAppeal(['Autora', 'ACTIVE'])]));
    published(appeal({ recipients: [{ nome: 'Autora', polo: 'A' }] }));
    await byOab();
    expect(consulted()).toEqual(['TJSP']);
  });

  it('o recurso que o JUS.BR mostra no superior não muda o tribunal do processo', async () => {
    searchProcesses.mockResolvedValue(page([jusbrAppeal(['Autora', 'ACTIVE'], ['Réu', 'PASSIVE'])]));
    published();
    const origin = { courtCode: 'TJSP', instance: 'FIRST', actionType: '', courtBranch: '' };
    expect(await byOab()).toMatchObject([origin]);
    expect(await byOab('TJSP')).toMatchObject([origin]);
    expect(await byOab('STJ')).toMatchObject([{ courtCode: 'STJ', instance: 'SUPERIOR', courtBranch: 'Terceira Turma' }]);
    expect(searchProcesses.mock.calls.map(([, options]) => options.court)).toEqual([null, 'TJSP', 'STJ']);
  });
});
