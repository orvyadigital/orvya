import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Neste repositório o nginx fica em infra/ na raiz, fora de frontend/ (no contêiner de testes, montado em /infra).
const nginxDir = join(__dirname, '../../../../infra/nginx');
const CONFIGS = ['default.conf', 'default.hmr.conf'];
const SECRET_PATHS = [
  '/reset-password/',
  '/invite/',
  '/api/v1/ical/',
  '/api/v1/webhooks/efi/tenant/',
  '/api/v1/auth/invite/',
  '/api/v1/me/devices/',
];

const format = (config: string) => /^log_format orvya_safe (.+);$/m.exec(config)?.[1] ?? '';

describe.each(CONFIGS)('logs do nginx em %s', (name) => {
  const config = readFileSync(join(nginxDir, name), 'utf8');

  it('declara o access_log em cada server, nunca no nível http', () => {
    expect(config).not.toMatch(/^access_log/m);
    const servers = config.split(/^server \{$/m).slice(1);
    expect(servers.length).toBeGreaterThan(0);
    for (const server of servers) expect(server).toMatch(/^ {2}access_log (\S+ orvya_safe|off);$/m);
  });

  it('registra a URI mascarada, nunca a original', () => {
    const format = /^log_format orvya_safe (.+);$/m.exec(config)?.[1];
    expect(format).toContain('$orvya_log_uri');
    expect(format).not.toMatch(/\$(request|request_uri|uri|args|query_string)\b/);
  });

  // Locations de regex sem error_log: o error_log grava a linha da requisição, com o token, sem passar pela máscara.
  const silent = [
    ...config.matchAll(/^ {2}location ~ (\S+) \{\n {4}error_log \/dev\/null;\n([\s\S]*?)^ {2}\}$/gm),
  ].map(([, pattern, body]) => ({ re: new RegExp(pattern), body }));

  it.each(SECRET_PATHS)('mascara %s no access_log', (path) => {
    expect(config).toMatch(new RegExp(`~\\^${path}\\S* ${path}\\[REDACTED\\];`));
  });

  it.each(SECRET_PATHS)('não grava %s no error_log', (path) => {
    const location = silent.find(({ re }) => re.test(`${path}token-secreto`));
    expect(location, path).toBeDefined();
    // As rotas da API seguem para o mesmo PHP-FPM de /api/.
    if (path.startsWith('/api/')) expect(location?.body).toContain('set $php app:9000;');
  });

  // A volta do "Conectar com ODSign" e a dos logins levam o código de autorização e o state na query, e o descadastro, o
  // token: fora do error_log, e o access_log grava só o caminho.
  it.each([
    '/api/v1/odsign/oauth/callback',
    '/api/v1/auth/google/callback',
    '/api/v1/auth/microsoft/callback',
    '/api/v1/email/unsubscribe',
  ])('não grava a query de %s no error_log', (path) => {
    const location = silent.find(({ re }) => re.test(path));
    expect(location, path).toBeDefined();
    expect(location?.body).toContain('set $php app:9000;');
    expect(format(config)).not.toMatch(/\$(args|query_string|request_uri)\b/);
  });

  it('mantém no error_log as rotas sem token', () => {
    for (const uri of ['/api/v1/matters', '/api/v1/odsign/envelopes', '/api/v1/me/devices', '/login', '/'])
      expect(
        silent.some(({ re }) => re.test(uri)),
        uri,
      ).toBe(false);
  });
});
