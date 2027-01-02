/** Conta recusada pelo tribunal: a mesma senha não sai de novo por outro perfil. Banco e SSO simulados; nenhum pedido sai da máquina. */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { PublicCourtError } from './engine/server/publicCourts/types';

const rows = new Map<string, unknown>();
/** Senha cadastrada por integração, quando difere da comum. */
let passwords: Record<string, string> = {};

vi.mock('./engine/server/crypto', () => ({ encryptJson: JSON.stringify, decryptJson: JSON.parse }));
vi.mock('./engine/server/operationLease', () => ({
  withOperationLease: async (_name: string, _options: object, task: (lease: object) => unknown) => task({}),
}));
vi.mock('./engine/server/integrationConfig', () => ({
  getIntegration: async (kind: string) => ({
    kind,
    exists: true,
    enabled: true,
    config: { useAccount: true, accountUsername: 'PR012345' },
    secrets: { accountPassword: passwords[kind] ?? 'senha' },
  }),
}));
vi.mock('./engine/server/db', () => {
  const row = (key: string) => (rows.has(key) ? { key, value: rows.get(key) } : null);
  const globalSetting = {
    findUnique: async ({ where }: { where: { key: string } }) => row(where.key),
    findMany: async ({ where }: { where: { key: { in: string[] } } }) => where.key.in.flatMap((key) => row(key) ?? []),
    update: async ({ where, data }: { where: { key: string }; data: { value: unknown } }) => void rows.set(where.key, data.value),
  };
  const tx = {
    globalSetting,
    $executeRaw: async (_sql: unknown, key: string) => void (rows.has(key) || rows.set(key, {})),
    $queryRaw: async (_sql: unknown, key: string) => [{ value: rows.get(key) }],
  };
  return { db: { globalSetting, $transaction: async (task: (client: typeof tx) => unknown) => task(tx) } };
});

const { ACCOUNT_PROFILES, courtAccountView, resetCourtSession, withCourtAccount } = await import('./engine/server/publicCourts/courtAccount');
type Court = Parameters<typeof withCourtAccount>[0];

/** Senha que o SSO aceita, se a sessão dele ainda está aberta e os sistemas que pedem uma ação depois do login. */
let accepted = '';
let ssoOpen = true;
let asking: string[] = [];
/** Sistemas de onde a senha saiu. */
const sent: string[] = [];

const redirect = (location: string, cookie: string) => new Response(null, { status: 302, headers: { location, 'set-cookie': cookie } });
/** O sistema manda ao SSO, que devolve com `code` quem tem a sessão dele ou acerta a senha. */
const portal = async (url: URL, init: { method: string; headers: Record<string, string>; body?: string }) => {
  const system = Object.values(ACCOUNT_PROFILES).find((profile) => profile.appOrigin === url.origin);
  if (system && url.searchParams.has('code'))
    return new Response(asking.includes(url.origin) ? 'Aceite o termo.' : '<a href="controlador.php?acao=sair&hash=1">Sair</a>', { headers: { 'set-cookie': 'sistema=1' } });
  if (system) return redirect(`${system.ssoOrigins[0]}/?volta=${url.origin}`, 'entrada=1');
  const origin = url.searchParams.get('volta')!;
  const back = () => redirect(`${origin}/?code=1`, 'sso=1');
  if (ssoOpen && /sso=1/.test(init.headers.Cookie ?? '')) return back();
  if (init.method === 'POST') {
    sent.push(origin);
    if (new URLSearchParams(init.body).get('password') === accepted) return back();
  }
  return new Response(`<form id="kc-form-login" action="${url}" method="post"><input name="username"><input type="password" name="password"></form>`);
};

/** Consulta com a conta; `expired`: a sessão guardada já caiu no tribunal, e a consulta entra de novo. */
const read = (court: Court, { expired = false, diagnostic = false } = {}) =>
  withCourtAccount(
    court,
    async () => {
      if (!expired) return 'lido';
      expired = false;
      throw new PublicCourtError('LOGIN_REQUIRED');
    },
    { diagnostic },
  );
const refusal = /^O eproc recusou o usuário e a senha/;
const refused = { code: 'ACCOUNT_REFUSED', message: expect.stringMatching(refusal) };

beforeAll(() => void vi.stubGlobal('fetch', portal));
afterAll(() => void vi.unstubAllGlobals());
beforeEach(() => {
  rows.clear();
  passwords = {};
  accepted = 'outra senha';
  ssoOpen = true;
  asking = [];
  sent.length = 0;
});

describe('conta recusada pelo tribunal', () => {
  it('não sai de novo pelos outros tribunais que usam a mesma conta', async () => {
    for (const court of ['JFSC', 'JFPR', 'JFRS', 'TRF4'] as const) await expect(read(court)).rejects.toMatchObject(refused);
    expect(sent).toEqual([ACCOUNT_PROFILES.JFSC.appOrigin]);
    expect((await courtAccountView('JFPR')).refused).toMatch(refusal);
  });

  it('não impede o tribunal com outra conta', async () => {
    passwords = { PUBLIC_JFSC: accepted };
    await expect(read('JFPR')).rejects.toMatchObject(refused);
    expect(await read('JFSC')).toBe('lido');
  });

  it('a sessão já aberta e a renovação sem senha continuam', async () => {
    accepted = 'senha';
    await read('JFPR');
    await read('TJPR_G2');
    accepted = 'outra senha';
    for (const court of ['JFSC', 'TJPR'] as const) await expect(read(court)).rejects.toMatchObject(refused);
    expect(await read('JFPR')).toBe('lido');
    expect(await read('TJPR_G2', { expired: true })).toBe('lido');
    ssoOpen = false;
    for (const court of ['JFPR', 'TJPR_G2'] as const) await expect(read(court, { expired: true })).rejects.toMatchObject(refused);
    expect(sent).toHaveLength(4);
  });

  it('a conta salva de novo e o login aceito no teste liberam os outros tribunais', async () => {
    await expect(read('JFSC')).rejects.toMatchObject(refused);
    await resetCourtSession('JFPR', { keepSession: true });
    expect((await courtAccountView('JFSC')).refused).toBeNull();

    await expect(read('JFRS')).rejects.toMatchObject(refused);
    accepted = 'senha';
    await read('JFPR', { diagnostic: true });
    expect((await courtAccountView('JFRS')).refused).toBeNull();
    expect(await read('TRF4')).toBe('lido');
  });

  it('a ação pedida por um sistema suspende só o login dele', async () => {
    accepted = 'senha';
    asking = [ACCOUNT_PROFILES.JFRS.appOrigin];
    await expect(read('JFRS')).rejects.toMatchObject({ code: 'ACCOUNT_ACTION' });
    expect(await read('JFPR')).toBe('lido');
  });
});
