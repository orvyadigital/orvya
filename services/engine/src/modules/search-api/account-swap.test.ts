/**
 * Contas das consultas no painel. Trocada: a senha e a chave guardadas são da de antes e não vão com a nova. Lida: os
 * documentos saem com o meio oculto. Removida: os limites ficam. Banco simulado.
 */
import type { SearchApiSourceUpdate } from '@orvya/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Ctx } from '../../core/context';

const rows = new Map<string, unknown>();

vi.mock('./engine/server/crypto', () => ({ encryptJson: JSON.stringify, decryptJson: JSON.parse }));
vi.mock('./engine/server/db', () => {
  const row = (key: string) => (rows.has(key) ? { key, value: rows.get(key), updatedAt: new Date() } : null);
  type Where = { where: { key: string } };
  const globalSetting = {
    findUnique: async ({ where }: Where) => row(where.key),
    findMany: async ({ where }: { where: { key: { in: string[] } } }) => where.key.in.flatMap((key) => row(key) ?? []),
    update: async ({ where, data }: Where & { data: { value: unknown } }) => void rows.set(where.key, data.value),
    upsert: async ({ where, update }: Where & { update: { value: unknown } }) => void rows.set(where.key, update.value),
    deleteMany: async () => undefined,
  };
  const tx = {
    globalSetting,
    $executeRaw: async (_sql: unknown, key: string) => void (rows.has(key) || rows.set(key, {})),
    $queryRaw: async (_sql: unknown, key: string) => [{ value: rows.get(key) }],
  };
  return { db: { globalSetting, $transaction: async (task: (client: typeof tx) => unknown) => task(tx) } };
});

vi.mock('./engine/server/jusbr/admin', async (original) => ({
  ...(await original<object>()),
  jusbrPanelInfo: async () => null,
}));

const { SearchApiService } = await import('./search-api.service');
const { getIntegration } = await import('./engine/server/integrationConfig');
const { saveCourtAccount } = await import('./engine/server/publicCourts/courtAccount');

const panel = (admin: object = {}) =>
  new SearchApiService(
    { admin } as never,
    {} as never,
    { log: async () => undefined } as never,
    { hit: async () => undefined } as never,
    { cron: () => undefined } as never,
  );
const asAdmin = <T>(task: () => Promise<T>) => Ctx.run({ requestId: 'teste', userId: 'admin' }, task);
const refused = (...paths: string[]) => ({
  code: 'VALIDATION_ERROR',
  details: { fieldErrors: paths.map((path) => expect.objectContaining({ path })) },
});

describe('conta do JUS.BR', () => {
  const [cpf, cpf2, other] = ['52998224725', '39053344705', '11144477735'];
  const secrets = { password: 'senha', totpSecret: 'JBSWY3DPEHPK3PXP', password2: 'senha-2', totpSecret2: 'KRSXG5CTMVRXEZLU' };
  const service = panel();
  vi.spyOn(service, 'source').mockResolvedValue(null as never);
  const save = (input: SearchApiSourceUpdate) => asAdmin(() => service.saveSource('JUSBR', input));

  beforeEach(() => {
    rows.clear();
    rows.set('searchApi.integration.JUSBR', {
      enabled: true,
      config: { authMethod: 'PASSWORD', cpf, account2: { authMethod: 'PASSWORD', cpf: cpf2 } },
      secretsEnc: JSON.stringify(secrets),
    });
  });

  it('outro CPF só entra com a senha e a chave dele, em cada conexão', async () => {
    await expect(save({ cpf: other })).rejects.toMatchObject(refused('password', 'totpSecret'));
    await expect(save({ cpf: other, password: 'outra' })).rejects.toMatchObject(refused('totpSecret'));
    await expect(save({ cpf2: other })).rejects.toMatchObject(refused('password2', 'totpSecret2'));
    expect(await getIntegration('JUSBR')).toMatchObject({ config: { cpf, account2: { cpf: cpf2 } }, secrets });

    await save({ cpf: other, password: 'outra', totpSecret: 'GEZDGNBVGY3TQOJQ' });
    expect(await getIntegration('JUSBR')).toMatchObject({
      config: { cpf: other, account2: { cpf: cpf2 } },
      secrets: { ...secrets, password: 'outra', totpSecret: 'GEZDGNBVGY3TQOJQ' },
    });
  });

  it('com o mesmo CPF ou sem ele, os campos em branco mantêm o que está guardado', async () => {
    await save({ cpf, cpf2, password: '', totpSecret: '' });
    await save({ pace: 'FIXED' });
    expect(await getIntegration('JUSBR')).toMatchObject({ config: { cpf, account2: { cpf: cpf2 } }, secrets });
  });

  it('o documento do titular do certificado sai com o meio oculto, nas duas conexões', async () => {
    const dates = { validFrom: '2026-05-10T14:32:00.000Z', validTo: '2027-05-10T14:32:00.000Z' };
    const certificate = (document: string) => ({ holder: 'Titular', document, issuer: 'AC de teste', fingerprint: 'a1', ...dates });
    rows.set('searchApi.integration.JUSBR', {
      enabled: true,
      config: {
        authMethod: 'CERTIFICATE',
        certificate: certificate(cpf),
        account2: { authMethod: 'CERTIFICATE', certificate: certificate(cpf2) },
      },
    });
    const none = { findUnique: async () => null };
    const source = await panel({ serviceHeartbeat: none, apiRateState: none }).source('JUSBR');
    expect(source.config).toMatchObject({
      certificate: { holder: 'Titular', document: '529.•••.•••-25' },
      account2: { certificate: { holder: 'Titular', document: '390.•••.•••-05' } },
    });
    expect(JSON.stringify(source)).not.toMatch(/\d{11}/);
  });

  it('remover as credenciais tira as duas contas e mantém as cotas e o ritmo', async () => {
    const limits = { dailyQuotaOffice: 300, dailyQuotaGlobal: 2000, pace: 'ADAPTIVE' as const, sessionLanes: 2 };
    await save({ ...limits, weeklyOabRerun: 'ON' });
    await asAdmin(() => service.removeSource('JUSBR'));
    const { enabled, secrets: left, config } = await getIntegration('JUSBR');
    expect([enabled, left, config]).toEqual([false, {}, { ...limits, credentialsChangedAt: expect.any(String) }]);
  });
});

it('remover a chave do CAPTCHA mantém os orçamentos e esquece o saldo lido', async () => {
  const limits = { dailyBudgetUsd: 3, monthlyBudgetUsd: 40, enrichmentShare: 0.55, lowBalanceUsd: 5 };
  rows.set('searchApi.integration.TWOCAPTCHA', {
    enabled: true,
    config: { ...limits, lastBalanceUsd: 12 },
    secretsEnc: JSON.stringify({ apiKey: 'chave' }),
  });
  const service = panel();
  vi.spyOn(service, 'captcha').mockResolvedValue(null as never);
  await asAdmin(() => service.clearCaptcha());
  const { enabled, secrets, config } = await getIntegration('TWOCAPTCHA');
  expect([enabled, secrets, config]).toEqual([false, {}, { ...limits, credentialsChangedAt: expect.any(String) }]);
});

describe('conta do tribunal', () => {
  const secrets = { accountPassword: 'senha', accountTotpSecret: 'JBSWY3DPEHPK3PXP' };
  beforeEach(() => {
    rows.clear();
    rows.set('searchApi.integration.PUBLIC_TJPR', {
      enabled: true,
      config: { useAccount: true, accountUsername: 'PR012345' },
      secretsEnc: JSON.stringify(secrets),
    });
  });

  it('outro usuário só entra com a senha dele, e a chave de antes sai', async () => {
    const swap = { useAccount: true, username: 'PR054321' };
    await expect(saveCourtAccount('TJPR', swap)).rejects.toMatchObject(refused('password'));
    expect((await getIntegration('PUBLIC_TJPR')).config.accountUsername).toBe('PR012345');

    await saveCourtAccount('TJPR', { ...swap, password: 'outra' });
    const saved = await getIntegration('PUBLIC_TJPR');
    expect([saved.config.accountUsername, saved.secrets]).toEqual(['PR054321', { accountPassword: 'outra' }]);
  });

  it('com o mesmo usuário ou sem ele, os campos em branco mantêm a senha e a chave', async () => {
    for (const username of ['pr012345', '', undefined]) await saveCourtAccount('TJPR', { useAccount: true, username });
    expect((await getIntegration('PUBLIC_TJPR')).secrets).toEqual(secrets);
  });
});
