// Google Play no workflow do app Android: diz o que está na loja e leva a ela uma versão nova.
//
// Uso (com PLAY_SERVICE_ACCOUNT_JSON no ambiente: o texto do arquivo da conta de serviço, puro ou em base64):
//   node scripts/google-play.mjs situacao             o que está em cada faixa da loja
//   node scripts/google-play.mjs proxima [versão]     versão e build do próximo envio (também em GITHUB_OUTPUT)
//   node scripts/google-play.mjs enviar <aab> <versão> <build> <novidades>
//                                                     põe o app em produção; aprovado pela Google, sai para todos
import { createPrivateKey, sign } from 'node:crypto';
import { appendFileSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { nextRelease } from './app-store-connect.mjs';

export const PACKAGE = 'net.orvya.android';
const API = 'https://androidpublisher.googleapis.com';
const APP = `/androidpublisher/v3/applications/${PACKAGE}`;
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const LANGUAGE = 'pt-BR';
/** A Google recusa novidades maiores que isto. */
export const NOTES_LIMIT = 500;

const base64url = (value) => Buffer.from(value).toString('base64url');

/** A conta de serviço, do jeito que o segredo foi gravado: o texto do arquivo ou ele em base64. */
export function readAccount(value) {
  const text = value?.trim();
  if (!text) throw new Error('Segredo ausente: PLAY_SERVICE_ACCOUNT_JSON');
  let account;
  try {
    account = JSON.parse(text.startsWith('{') ? text : Buffer.from(text, 'base64').toString('utf8'));
  } catch {
    throw new Error('PLAY_SERVICE_ACCOUNT_JSON não é o arquivo .json de uma conta de serviço.');
  }
  if (!account.client_email || !account.private_key)
    throw new Error('PLAY_SERVICE_ACCOUNT_JSON está sem o e-mail ou sem a chave da conta de serviço.');
  return account;
}

/** Pedido de acesso assinado pela conta de serviço (RS256), válido por uma hora. */
export function createAssertion(account, now = Date.now()) {
  const issuedAt = Math.floor(now / 1000);
  const header = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const payload = base64url(
    JSON.stringify({
      iss: account.client_email,
      scope: 'https://www.googleapis.com/auth/androidpublisher',
      aud: TOKEN_URL,
      iat: issuedAt,
      exp: issuedAt + 3600,
    }),
  );
  const signature = sign(
    'sha256',
    Buffer.from(`${header}.${payload}`),
    createPrivateKey(account.private_key),
  );
  return `${header}.${payload}.${signature.toString('base64url')}`;
}

/** Números das versões já usadas: nas faixas, o nome costuma ser "1.0.14" ou "14 (1.0.14)". */
export function usedReleases({ tracks, bundles, apks }) {
  const releases = tracks.flatMap((track) => track.releases ?? []);
  return {
    versions: releases.flatMap(({ name }) => /\d+(?:\.\d+){1,2}/.exec(name ?? '')?.[0] ?? []),
    builds: [
      ...releases.flatMap(({ versionCodes }) => versionCodes ?? []),
      ...[...bundles, ...apks].map(({ versionCode }) => versionCode),
    ].map(String),
  };
}

/** O texto das novidades, dentro do limite da loja. */
export function readNotes(text) {
  const notes = text.trim();
  if (!notes) throw new Error('As novidades estão vazias.');
  const size = [...notes].length;
  if (size > NOTES_LIMIT) throw new Error(`As novidades têm ${size} letras; a Google aceita ${NOTES_LIMIT}.`);
  return notes;
}

/** A versão na faixa de produção, para todos de uma vez. */
export const productionRelease = ({ version, build, notes }) => ({
  track: 'production',
  releases: [
    {
      name: version,
      versionCodes: [build],
      status: 'completed',
      releaseNotes: [{ language: LANGUAGE, text: notes }],
    },
  ],
});

async function answer(response, what) {
  const text = await response.text();
  if (response.ok) return text ? JSON.parse(text) : {};
  let message = text.slice(0, 300);
  try {
    const { error, error_description: description } = JSON.parse(text);
    message = error?.message ?? description ?? message;
  } catch {
    // Resposta que não é JSON: vale o começo dela.
  }
  throw new Error(`${what}: ${response.status} ${message}`);
}

async function connect() {
  const account = readAccount(process.env.PLAY_SERVICE_ACCOUNT_JSON);
  const { access_token: token } = await answer(
    await fetch(TOKEN_URL, {
      method: 'POST',
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion: createAssertion(account),
      }),
    }),
    'A Google não aceitou a conta de serviço',
  );
  const authorization = `Bearer ${token}`;
  return async (method, path, body, type = 'application/json') =>
    answer(
      await fetch(`${API}${path}`, {
        method,
        headers: { authorization, ...(body && { 'content-type': type }) },
        body: body && type === 'application/json' ? JSON.stringify(body) : body,
      }),
      `Google Play, ${method} ${path.replace(/edits\/[^/:]+/, 'edits/…')}`,
    );
}

/** Uma edição da loja: nada muda para ninguém até `commit`, e o que não foi confirmado é descartado. */
async function withEdit(work) {
  const call = await connect();
  const { id } = await call('POST', `${APP}/edits`, {});
  const edit = `${APP}/edits/${id}`;
  let committed = false;
  try {
    return await work({
      call,
      edit,
      commit: async () => {
        await call('POST', `${edit}:commit`);
        committed = true;
      },
    });
  } finally {
    if (!committed) await call('DELETE', edit).catch(() => {});
  }
}

async function loadStore({ call, edit }) {
  const [{ tracks = [] }, { bundles = [] }, { apks = [] }] = await Promise.all([
    call('GET', `${edit}/tracks`),
    call('GET', `${edit}/bundles`),
    call('GET', `${edit}/apks`),
  ]);
  return { tracks, bundles, apks };
}

async function situacao() {
  const { tracks } = await withEdit(loadStore);
  for (const { track, releases = [] } of tracks)
    for (const { name, status, versionCodes = [] } of releases)
      console.log(`${track}: ${name ?? 'sem nome'}, build ${versionCodes.join(', ') || '—'}, ${status}`);
}

async function proxima(wanted) {
  if (wanted && !/^\d+\.\d+\.\d+$/.test(wanted)) throw new Error(`Versão inválida: ${wanted}`);
  const used = usedReleases(await withEdit(loadStore));
  const { version, build, highestVersion } = nextRelease({ ...used, wanted });
  if (wanted && version !== wanted)
    throw new Error(`A versão ${wanted} precisa ser maior que a da loja, ${highestVersion}.`);
  console.log(`Maior versão na loja: ${highestVersion}. Este envio: ${version} (${build}).`);
  if (process.env.GITHUB_OUTPUT)
    appendFileSync(process.env.GITHUB_OUTPUT, `version=${version}\nbuild=${build}\n`);
}

async function enviar(file, version, build, notesFile) {
  if (!file || !version || !build || !notesFile)
    throw new Error('Uso: enviar <aab> <versão> <build> <novidades>');
  const notes = readNotes(readFileSync(notesFile, 'utf8'));
  await withEdit(async ({ call, edit, commit }) => {
    const { versionCode } = await call(
      'POST',
      `/upload${edit}/bundles?uploadType=media`,
      readFileSync(file),
      'application/octet-stream',
    );
    if (String(versionCode) !== build)
      throw new Error(`O app chegou com o build ${versionCode}, e o esperado era ${build}.`);
    console.log(`App recebido: ${version} (${build}).`);
    await call('PUT', `${edit}/tracks/production`, productionRelease({ version, build, notes }));
    await call('POST', `${edit}:validate`);
    await commit();
  });
  console.log(`Google Play: ${version} (${build}) enviada à revisão, em produção.`);
}

const COMMANDS = { situacao, proxima, enviar };

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [name, ...args] = process.argv.slice(2);
  const command = COMMANDS[name];
  try {
    if (!command) throw new Error(`Comandos: ${Object.keys(COMMANDS).join(', ')}`);
    await command(...args);
  } catch (error) {
    console.error(`::error::${error.message}`);
    process.exitCode = 1;
  }
}
