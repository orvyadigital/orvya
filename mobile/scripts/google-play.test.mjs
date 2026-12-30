import assert from 'node:assert/strict';
import { generateKeyPairSync, verify } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { nextRelease } from './app-store-connect.mjs';
import {
  createAssertion,
  NOTES_LIMIT,
  productionRelease,
  readAccount,
  readNotes,
  usedReleases,
} from './google-play.mjs';

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const account = {
  client_email: 'envio@exemplo.iam.gserviceaccount.com',
  private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }),
};

test('lê a conta de serviço pura ou em base64, e recusa o que não é uma', () => {
  const text = JSON.stringify(account);
  assert.deepEqual(readAccount(` ${text}\n`), account);
  assert.deepEqual(readAccount(Buffer.from(text).toString('base64')), account);
  assert.throws(() => readAccount(''), /Segredo ausente/);
  assert.throws(() => readAccount('qualquer coisa'), /não é o arquivo/);
  assert.throws(() => readAccount('{"client_email":"a"}'), /sem o e-mail ou sem a chave/);
});

test('assina o pedido de acesso no formato que a Google confere', () => {
  const [header, payload, signature] = createAssertion(account, Date.UTC(2026, 11, 30)).split('.');
  const claims = JSON.parse(Buffer.from(payload, 'base64url').toString());
  assert.equal(claims.iss, account.client_email);
  assert.equal(claims.exp - claims.iat, 3600);
  assert.ok(
    verify('sha256', Buffer.from(`${header}.${payload}`), publicKey, Buffer.from(signature, 'base64url')),
  );
});

test('o próximo envio passa de tudo o que já foi à loja, em qualquer faixa', () => {
  const used = usedReleases({
    tracks: [
      { track: 'production', releases: [{ name: '1.0.14', versionCodes: ['27'] }] },
      { track: 'internal', releases: [{ name: '29 (1.0.15)', versionCodes: ['29'] }, { status: 'draft' }] },
      { track: 'beta' },
    ],
    bundles: [{ versionCode: 31 }],
    apks: [{ versionCode: 3 }],
  });
  assert.deepEqual(used.versions, ['1.0.14', '1.0.15']);
  const next = nextRelease({ ...used, wanted: '2.0.16' });
  assert.deepEqual([next.version, next.build], ['2.0.16', '32']);
});

test('a versão vai para todos, com as novidades em português', () => {
  const { track, releases } = productionRelease({ version: '2.0.16', build: '32', notes: 'Novo app.' });
  assert.equal(track, 'production');
  assert.deepEqual(releases, [
    {
      name: '2.0.16',
      versionCodes: ['32'],
      status: 'completed',
      releaseNotes: [{ language: 'pt-BR', text: 'Novo app.' }],
    },
  ]);
});

test('as novidades do envio cabem no limite da loja', () => {
  assert.ok(readNotes(readFileSync(new URL('../loja/novidades-android.txt', import.meta.url), 'utf8')));
  assert.throws(() => readNotes('  \n'), /vazias/);
  assert.throws(() => readNotes('a'.repeat(NOTES_LIMIT + 1)), /501 letras/);
});
