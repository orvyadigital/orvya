import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const SCRIPT = fileURLToPath(new URL('./esperar-testes.sh', import.meta.url));

/** Roda a espera com um `gh` de mentira que responde `answer`. */
function wait(answer, env = {}) {
  const bin = mkdtempSync(join(tmpdir(), 'orvya-gh-'));
  try {
    writeFileSync(join(bin, 'gh'), `#!/bin/sh\n${answer}\n`);
    chmodSync(join(bin, 'gh'), 0o755);
    const { status, stdout } = spawnSync('bash', [SCRIPT], {
      encoding: 'utf8',
      env: {
        PATH: `${bin}:${process.env.PATH}`,
        GITHUB_REPOSITORY: 'a/b',
        GITHUB_RUN_ID: '1',
        ESPERA_MAXIMA: '0',
        ...env,
      },
    });
    return { sent: status === 0, stdout };
  } finally {
    rmSync(bin, { recursive: true, force: true });
  }
}

test('só envia com os testes aprovados', () => {
  assert.equal(wait('echo success').sent, true);
  for (const result of ['failure', 'cancelled', 'timed_out'])
    assert.equal(wait(`echo ${result}`).sent, false);
});

test('testes que não rodaram só servem quando o disparo os dispensou', () => {
  assert.equal(wait('echo skipped').sent, false);
  assert.equal(wait('echo skipped', { TESTES_DISPENSADOS: 'sim' }).sent, true);
  assert.equal(wait('echo failure', { TESTES_DISPENSADOS: 'sim' }).sent, false);
});

test('sem resposta até o prazo, nada é enviado', () => {
  for (const answer of ['echo andamento', 'exit 1']) {
    const { sent, stdout } = wait(answer);
    assert.equal(sent, false);
    assert.match(stdout, /não terminaram a tempo/);
  }
});
