// App Store Connect nos workflows do app móvel. Quem envia o build é o xcodebuild ou o Codemagic. Tudo aqui só lê, menos
// `preparar` e `revisao`, que levam uma versão à revisão da App Store.
//
// Uso (com ASC_KEY_ID, ASC_ISSUER_ID e ASC_KEY_P8_BASE64 no ambiente, ou com as variáveis que o Codemagic já preenche):
//   node scripts/app-store-connect.mjs situacao               resumo do app: versões, últimos builds e grupos internos
//   node scripts/app-store-connect.mjs proxima [versão]       versão e build do próximo envio (também em GITHUB_OUTPUT)
//   node scripts/app-store-connect.mjs aguardar <versão> <build>   espera o processamento do build no TestFlight
//   node scripts/app-store-connect.mjs perfil <arquivo>       guarda o perfil da App Store em vigor
//   node scripts/app-store-connect.mjs chave <arquivo>        guarda a chave .p8 no formato que o xcodebuild lê
//   node scripts/app-store-connect.mjs preparar <versão> <novidades>   cria a versão na loja, com o texto do arquivo
//   node scripts/app-store-connect.mjs revisao <versão> <build>        pede a revisão; aprovada, a versão sai sozinha
import { createPrivateKey, sign } from 'node:crypto';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

export const BUNDLE_ID = 'net.orvya.ios';
const API = 'https://api.appstoreconnect.apple.com';

const base64url = (value) => Buffer.from(value).toString('base64url');

/**
 * Token de acesso (ES256) válido por 15 minutos; a Apple recusa os de mais de 20. Sem `issuerId`, é o de uma chave
 * individual (criada no perfil da pessoa, e não na equipe).
 */
export function createToken({ keyId, issuerId, privateKey, now = Date.now() }) {
  const issuedAt = Math.floor(now / 1000);
  const header = base64url(JSON.stringify({ alg: 'ES256', kid: keyId, typ: 'JWT' }));
  const payload = base64url(
    JSON.stringify({
      ...(issuerId ? { iss: issuerId } : { sub: 'user' }),
      iat: issuedAt,
      exp: issuedAt + 15 * 60,
      aud: 'appstoreconnect-v1',
    }),
  );
  const signature = sign('sha256', Buffer.from(`${header}.${payload}`), {
    key: privateKey,
    dsaEncoding: 'ieee-p1363',
  });
  return `${header}.${payload}.${signature.toString('base64url')}`;
}

/**
 * A chave .p8 do jeito que cada serviço a entrega: o texto do arquivo (com as quebras de linha, com "\n" escrito ou com
 * espaços no lugar), só o miolo dele, tudo em base64 (como no segredo do GitHub) ou o endereço de um arquivo ou de outra
 * variável ("@file:…" e "@env:…", do Codemagic).
 */
export function readPrivateKey(value) {
  let text = value.trim();
  if (text.startsWith('@file:')) text = readFileSync(text.slice('@file:'.length), 'utf8');
  else if (text.startsWith('@env:')) text = process.env[text.slice('@env:'.length)] ?? '';
  const decoded = Buffer.from(text, 'base64').toString('latin1');
  if (decoded.includes('-----BEGIN')) text = decoded;
  const body = text
    .replaceAll('\\n', '')
    .replace(/-----[^-]+-----/g, '')
    .replace(/[\s"']/g, '');
  try {
    return createPrivateKey({ key: Buffer.from(body, 'base64'), format: 'der', type: 'pkcs8' });
  } catch {
    // Diz o que chegou sem mostrar a chave.
    const kind = text.includes('-----BEGIN') ? 'com cabeçalho' : 'sem cabeçalho';
    throw new Error(
      `A chave do App Store Connect não está num formato conhecido (${value.length} letras, ${kind}).`,
    );
  }
}

/** Compara versões "1.2.3" número a número (partes ausentes valem zero). */
export function compareVersions(a, b) {
  const left = a.split('.').map(Number);
  const right = b.split('.').map(Number);
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    const diff = (left[i] ?? 0) - (right[i] ?? 0);
    if (diff) return Math.sign(diff);
  }
  return 0;
}

const maxVersion = (versions) =>
  versions.reduce((max, v) => (compareVersions(v, max) > 0 ? v : max), '0.0.0');

/**
 * Próximo envio: a versão pedida, se for maior que tudo o que já foi enviado ou publicado; senão, a maior já enviada
 * com o último número somado de um. O build é sempre maior que o maior já enviado em qualquer versão. Pedida em outro
 * formato, recusa aqui: a loja só recusaria no envio, depois da montagem inteira.
 */
export function nextRelease({ versions, builds, wanted }) {
  if (wanted && !/^\d+\.\d+\.\d+$/.test(wanted))
    throw new Error(`Versão inválida: ${wanted}. Use três números, como 2.0.0.`);
  const highest = maxVersion(versions.filter((v) => /^\d+(\.\d+){0,2}$/.test(v)));
  const bumped = highest.split('.').map(Number);
  while (bumped.length < 3) bumped.push(0);
  bumped[2] += 1;
  const version = wanted && compareVersions(wanted, highest) > 0 ? wanted : bumped.join('.');
  const highestBuild = builds.map((b) => Number.parseInt(b, 10)).filter(Number.isFinite);
  return { version, build: String(Math.max(0, ...highestBuild) + 1), highestVersion: highest };
}

/** Perfil da App Store em vigor que vale por mais tempo; `null` quando não há nenhum. */
export function currentProfile(profiles, now = Date.now()) {
  const valid = profiles
    .map(({ attributes }) => attributes)
    .filter(
      ({ profileType, profileState, expirationDate }) =>
        profileType === 'IOS_APP_STORE' && profileState === 'ACTIVE' && Date.parse(expirationDate) > now,
    );
  return valid.sort((a, b) => Date.parse(b.expirationDate) - Date.parse(a.expirationDate))[0] ?? null;
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** O que dá para dizer dos segredos sem mostrar nenhum: com a chave recusada, aponta o que conferir. */
export function describeCredentials({ keyId, issuerId }) {
  const form = (value, right) =>
    `${value.length} letras, formato ${right.test(value) ? 'certo' : 'estranho'}`;
  return `ASC_KEY_ID: ${form(keyId, /^[A-Z0-9]{10}$/)}. ASC_ISSUER_ID: ${form(issuerId, UUID)}.`;
}

function readCredentials() {
  const { env } = process;
  const given = {
    ASC_KEY_ID: env.ASC_KEY_ID || env.APP_STORE_CONNECT_KEY_IDENTIFIER,
    ASC_ISSUER_ID: env.ASC_ISSUER_ID || env.APP_STORE_CONNECT_ISSUER_ID,
    ASC_KEY_P8_BASE64: env.ASC_KEY_P8_BASE64 || env.APP_STORE_CONNECT_PRIVATE_KEY,
  };
  const missing = Object.keys(given).filter((name) => !given[name]);
  if (missing.length) throw new Error(`Segredos ausentes: ${missing.join(', ')}`);
  return {
    keyId: given.ASC_KEY_ID.trim(),
    issuerId: given.ASC_ISSUER_ID.trim(),
    privateKey: readPrivateKey(given.ASC_KEY_P8_BASE64),
  };
}

const EDITABLE = [
  'PREPARE_FOR_SUBMISSION',
  'DEVELOPER_REJECTED',
  'REJECTED',
  'METADATA_REJECTED',
  'INVALID_BINARY',
];
const CLOSED = [
  'READY_FOR_SALE',
  'REPLACED_WITH_NEW_VERSION',
  'REMOVED_FROM_SALE',
  'DEVELOPER_REMOVED_FROM_SALE',
];

/**
 * Versão da loja que recebe o envio: a que está em edição (a Apple só aceita uma por vez) ou `null`, para criar outra.
 * Com uma versão já na revisão ou à espera de sair, recusa: enviar outra por cima a tiraria da fila.
 */
export function editableVersion(versions) {
  const busy = versions.find(({ state }) => !EDITABLE.includes(state) && !CLOSED.includes(state));
  if (busy) throw new Error(`A versão ${busy.version} já está em andamento na loja: ${busy.state}.`);
  return versions.find(({ state }) => EDITABLE.includes(state)) ?? null;
}

const request = (url, credentials, method, body) =>
  fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${createToken(credentials)}`,
      ...(body && { 'Content-Type': 'application/json' }),
    },
    body: body && JSON.stringify(body),
  });

function client() {
  let credentials = readCredentials();
  const send = async (method, path, body) => {
    const url = path.startsWith('http') ? path : `${API}${path}`;
    let response = await request(url, credentials, method, body);
    if (response.status === 401 && credentials.issuerId) {
      const individual = { ...credentials, issuerId: undefined };
      const second = await request(url, individual, method, body);
      if (second.status === 401)
        throw new Error(
          'A Apple recusou a chave do App Store Connect, como chave de equipe e como individual. Os três segredos precisam ' +
            `ser da mesma chave, e ela não pode ter sido revogada. ${describeCredentials(credentials)}`,
        );
      console.log('A chave é individual: o acesso vai sem o emissor.');
      credentials = individual;
      response = second;
    }
    if (!response.ok) {
      const answer = await response.json().catch(() => null);
      // A recusa de uma revisão traz o que falta na ficha em `associatedErrors`.
      const reason =
        answer?.errors
          ?.flatMap((e) => [e, ...Object.values(e.meta?.associatedErrors ?? {}).flat()])
          .map((e) => `${e.code}: ${e.detail ?? e.title}`)
          .join('; ') ?? response.statusText;
      throw Object.assign(
        new Error(`App Store Connect respondeu ${response.status} em ${new URL(url).pathname}: ${reason}`),
        { status: response.status },
      );
    }
    return response.status === 204 ? null : response.json();
  };
  const get = (path) => send('GET', path);
  const all = async (path) => {
    const data = [];
    const included = [];
    for (let next = path; next;) {
      const page = await get(next);
      data.push(...page.data);
      included.push(...(page.included ?? []));
      next = page.links?.next ?? null;
    }
    return { data, included };
  };
  return { get, all, send };
}

async function loadApp({ get }) {
  const { data } = await get(`/v1/apps?filter[bundleId]=${BUNDLE_ID}&fields[apps]=name,bundleId`);
  const app = data.find((item) => item.attributes.bundleId === BUNDLE_ID);
  if (!app) throw new Error(`App ${BUNDLE_ID} não encontrado com esta chave.`);
  return app;
}

async function loadBuilds({ all }, appId) {
  const { data, included } = await all(
    `/v1/builds?filter[app]=${appId}&sort=-uploadedDate&limit=200&include=preReleaseVersion` +
      '&fields[builds]=version,uploadedDate,processingState,expired,preReleaseVersion&fields[preReleaseVersions]=version,platform',
  );
  const versions = new Map(included.map((item) => [item.id, item.attributes]));
  return data
    .map((item) => {
      const release = versions.get(item.relationships?.preReleaseVersion?.data?.id);
      return {
        id: item.id,
        version: release?.version ?? '0',
        platform: release?.platform ?? 'IOS',
        build: item.attributes.version,
        state: item.attributes.processingState,
        expired: item.attributes.expired,
        uploadedAt: item.attributes.uploadedDate,
      };
    })
    .filter((item) => item.platform === 'IOS');
}

async function loadVersions({ all }, appId) {
  const pre = await all(
    `/v1/preReleaseVersions?filter[app]=${appId}&limit=200&fields[preReleaseVersions]=version,platform`,
  );
  const store = await all(
    `/v1/apps/${appId}/appStoreVersions?limit=50&fields[appStoreVersions]=versionString,appStoreState,platform`,
  );
  return {
    testflight: pre.data.filter((v) => v.attributes.platform === 'IOS').map((v) => v.attributes.version),
    store: store.data
      .filter((v) => v.attributes.platform === 'IOS')
      .map((v) => ({ id: v.id, version: v.attributes.versionString, state: v.attributes.appStoreState })),
  };
}

const output = (values) => {
  if (!process.env.GITHUB_OUTPUT) return;
  appendFileSync(
    process.env.GITHUB_OUTPUT,
    Object.entries(values)
      .map(([k, v]) => `${k}=${v}\n`)
      .join(''),
  );
};

const loadGroups = async ({ all }, appId) =>
  (
    await all(
      `/v1/betaGroups?filter[app]=${appId}&limit=50&fields[betaGroups]=name,isInternalGroup,hasAccessToAllBuilds`,
    )
  ).data.map((group) => group.attributes);

async function situacao() {
  const api = client();
  const app = await loadApp(api);
  const [builds, versions] = [await loadBuilds(api, app.id), await loadVersions(api, app.id)];
  console.log(`App: ${app.attributes.name} (${BUNDLE_ID})`);
  console.log(
    `Versões na loja: ${versions.store.map((v) => `${v.version} [${v.state}]`).join(', ') || 'nenhuma'}`,
  );
  console.log(`Versões no TestFlight: ${versions.testflight.join(', ') || 'nenhuma'}`);
  for (const b of builds.slice(0, 15))
    console.log(
      `Build ${b.version} (${b.build}) · ${b.state}${b.expired ? ' · expirado' : ''} · ${b.uploadedAt}`,
    );
  for (const g of await loadGroups(api, app.id))
    console.log(
      `Grupo ${g.isInternalGroup ? 'interno' : 'externo'}: ${g.name}` +
        (g.isInternalGroup ? ` · recebe todos os builds: ${g.hasAccessToAllBuilds ? 'sim' : 'não'}` : ''),
    );
}

async function proxima(wanted) {
  const api = client();
  const app = await loadApp(api);
  const builds = await loadBuilds(api, app.id);
  const versions = await loadVersions(api, app.id);
  const next = nextRelease({
    versions: [
      ...versions.testflight,
      ...versions.store.map((v) => v.version),
      ...builds.map((b) => b.version),
    ],
    builds: builds.map((b) => b.build),
    wanted,
  });
  console.log(
    `Maior versão já enviada: ${next.highestVersion}. Próximo envio: ${next.version} (${next.build}).`,
  );
  output({ version: next.version, build: next.build });
}

/** Falha que passa sozinha: a rede (o `fetch` diz a causa), o limite de consultas ou um erro do lado da Apple. */
const passing = ({ status, cause }) => (status ? status === 429 || status >= 500 : cause !== undefined);

/** Espera o App Store Connect terminar de processar o build; falha se ele for recusado ou se passar do prazo. */
export async function aguardar(version, build, { minutes = 45, interval = 30_000 } = {}) {
  const api = client();
  const deadline = Date.now() + minutes * 60_000;
  // O app já está com a Apple: uma consulta que falha não derruba o envio, tenta de novo até o prazo.
  const ask = async (question) => {
    for (;;)
      try {
        return await question();
      } catch (error) {
        if (!passing(error) || Date.now() >= deadline) throw error;
        console.log(`${new Date().toISOString()} · Consulta sem resposta, nova tentativa: ${error.message}`);
        await sleep(interval);
      }
  };
  const app = await ask(() => loadApp(api));
  let last = '';
  while (Date.now() < deadline) {
    const builds = await ask(() => loadBuilds(api, app.id));
    const found = builds.find((b) => b.version === version && b.build === build);
    const state = found?.state ?? 'AGUARDANDO';
    if (state !== last) console.log(`${new Date().toISOString()} · ${version} (${build}): ${state}`);
    last = state;
    if (state === 'VALID') {
      output({ processed: 'true' });
      const internal = (await ask(() => loadGroups(api, app.id))).filter((group) => group.isInternalGroup);
      const automatic = internal.filter((group) => group.hasAccessToAllBuilds).map((group) => group.name);
      if (automatic.length) console.log(`Disponível para o teste interno: ${automatic.join(', ')}.`);
      else
        console.log(
          '::warning::Nenhum grupo interno recebe os builds sozinho: em App Store Connect › TestFlight, adicione este build ao grupo de teste interno.',
        );
      return;
    }
    if (state === 'INVALID' || state === 'FAILED')
      throw new Error(`O build ${version} (${build}) foi recusado: ${state}.`);
    await sleep(interval);
  }
  throw new Error(
    `O build ${version} (${build}) ainda não terminou de processar depois de ${minutes} minutos.`,
  );
}

async function perfil(file) {
  const { all } = client();
  // O filtro da Apple aceita também os identificadores que só começam igual.
  const { data } = await all(`/v1/bundleIds?filter[identifier]=${BUNDLE_ID}&filter[platform]=IOS&limit=200`);
  const app = data.find((item) => item.attributes.identifier === BUNDLE_ID);
  if (!app) throw new Error(`Identificador ${BUNDLE_ID} não encontrado com esta chave.`);
  const profile = currentProfile((await all(`/v1/bundleIds/${app.id}/profiles?limit=200`)).data);
  if (!profile) throw new Error(`Nenhum perfil da App Store em vigor para ${BUNDLE_ID}.`);
  writeFileSync(file, Buffer.from(profile.profileContent, 'base64'), { mode: 0o600 });
  console.log(`Perfil da Apple: ${profile.name}, válido até ${profile.expirationDate.slice(0, 10)}.`);
}

async function chave(file) {
  writeFileSync(file, readCredentials().privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 });
}

const linked = (type, id) => ({ data: { type, id } });

/** Envio à revisão ainda aberto. O que a Apple devolveu com pendências se resolve no site dela, com a resposta ao revisor. */
async function openSubmission({ all }, appId) {
  const { data } = await all(
    `/v1/reviewSubmissions?filter[app]=${appId}&filter[platform]=IOS` +
      '&filter[state]=READY_FOR_REVIEW,WAITING_FOR_REVIEW,IN_REVIEW,UNRESOLVED_ISSUES',
  );
  const busy = data.find((item) => item.attributes.state !== 'READY_FOR_REVIEW');
  if (busy) throw new Error(`Já há um envio em andamento na revisão da Apple: ${busy.attributes.state}.`);
  return data[0] ?? null;
}

/** Antes do build, para uma chave sem permissão ou uma ficha incompleta aparecer em segundos, e não depois do Mac. */
async function preparar(version, file) {
  const notes = readFileSync(file, 'utf8').trim();
  if (!notes || notes.length > 4000) throw new Error('As novidades precisam ter de 1 a 4.000 letras.');
  const api = client();
  const app = await loadApp(api);
  await openSubmission(api, app.id);
  const current = editableVersion((await loadVersions(api, app.id)).store);
  // Sai sozinha assim que a Apple aprova.
  const attributes = { versionString: version, releaseType: 'AFTER_APPROVAL' };
  const { data: saved } = current
    ? await api.send('PATCH', `/v1/appStoreVersions/${current.id}`, {
        data: { type: 'appStoreVersions', id: current.id, attributes },
      })
    : await api.send('POST', '/v1/appStoreVersions', {
        data: {
          type: 'appStoreVersions',
          attributes: { ...attributes, platform: 'IOS' },
          relationships: { app: linked('apps', app.id) },
        },
      });
  const { data: texts } = await api.all(`/v1/appStoreVersions/${saved.id}/appStoreVersionLocalizations`);
  if (!texts.length) throw new Error('A versão da loja está sem ficha em nenhum idioma.');
  for (const { id } of texts)
    await api.send('PATCH', `/v1/appStoreVersionLocalizations/${id}`, {
      data: { type: 'appStoreVersionLocalizations', id, attributes: { whatsNew: notes } },
    });
  // Sem uma conta para entrar, a Apple recusa o app. O registro é público: diz só se ela existe.
  const { data: review } = await api.get(`/v1/appStoreVersions/${saved.id}/appStoreReviewDetail`);
  if (!review?.attributes.demoAccountName)
    throw new Error('Falta a conta de demonstração do revisor: App Store Connect › versão › Revisão do app.');
  const languages = texts.map(({ attributes: { locale } }) => locale).join(', ');
  console.log(`Versão ${version} pronta na loja (${languages}), com a conta do revisor e saída automática.`);
}

async function revisao(version, build) {
  const api = client();
  const app = await loadApp(api);
  const target = editableVersion((await loadVersions(api, app.id)).store);
  if (target?.version !== version) throw new Error(`A versão ${version} não está em edição na loja.`);
  const found = (await loadBuilds(api, app.id)).find((b) => b.version === version && b.build === build);
  if (found?.state !== 'VALID') throw new Error(`O build ${version} (${build}) não está pronto para a loja.`);
  await api.send(
    'PATCH',
    `/v1/appStoreVersions/${target.id}/relationships/build`,
    linked('builds', found.id),
  );
  const submission =
    (await openSubmission(api, app.id)) ??
    (
      await api.send('POST', '/v1/reviewSubmissions', {
        data: {
          type: 'reviewSubmissions',
          attributes: { platform: 'IOS' },
          relationships: { app: linked('apps', app.id) },
        },
      })
    ).data;
  // Um envio que parou no meio já pode trazer a versão.
  const { data: items } = await api.all(
    `/v1/reviewSubmissions/${submission.id}/items?include=appStoreVersion`,
  );
  if (!items.some((item) => item.relationships?.appStoreVersion?.data?.id === target.id))
    await api.send('POST', '/v1/reviewSubmissionItems', {
      data: {
        type: 'reviewSubmissionItems',
        relationships: {
          reviewSubmission: linked('reviewSubmissions', submission.id),
          appStoreVersion: linked('appStoreVersions', target.id),
        },
      },
    });
  const { data: sent } = await api.send('PATCH', `/v1/reviewSubmissions/${submission.id}`, {
    data: { type: 'reviewSubmissions', id: submission.id, attributes: { submitted: true } },
  });
  console.log(`Versão ${version} (${build}) enviada à revisão da Apple: ${sent.attributes.state}.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [command, ...args] = process.argv.slice(2);
  const commands = {
    situacao,
    proxima: () => proxima(args[0]),
    aguardar: () => aguardar(args[0], args[1]),
    perfil: () => perfil(args[0]),
    chave: () => chave(args[0]),
    preparar: () => preparar(args[0], args[1]),
    revisao: () => revisao(args[0], args[1]),
  };
  const run = commands[command];
  if (!run) {
    console.error(
      'Uso: situacao | proxima [versão] | aguardar <versão> <build> | perfil <arquivo> | chave <arquivo> | ' +
        'preparar <versão> <novidades> | revisao <versão> <build>',
    );
    process.exit(2);
  }
  await run().catch((error) => {
    console.error(`::error::${error.message}`);
    process.exit(1);
  });
}
