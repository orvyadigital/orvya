import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const SCRIPT = fileURLToPath(new URL('./esperar-mac.sh', import.meta.url));
const WORKFLOW = fileURLToPath(new URL('../../.github/workflows/mobile.yml', import.meta.url));

/** Roda a espera com um `gh` de mentira que responde `answer` e devolve o que ela gravou. */
function wait(answer) {
  const bin = mkdtempSync(join(tmpdir(), 'orvya-gh-'));
  try {
    writeFileSync(join(bin, 'gh'), `#!/bin/sh\n${answer}\n`);
    chmodSync(join(bin, 'gh'), 0o755);
    const output = join(bin, 'saida');
    const { status, stdout } = spawnSync('bash', [SCRIPT], {
      encoding: 'utf8',
      env: {
        PATH: `${bin}:${process.env.PATH}`,
        GITHUB_REPOSITORY: 'a/b',
        GITHUB_RUN_ID: '1',
        GITHUB_OUTPUT: output,
        ESPERA_MAXIMA: '0',
      },
    });
    assert.equal(status, 0);
    return { saved: readFileSync(output, 'utf8').trim(), stdout };
  } finally {
    rmSync(bin, { recursive: true, force: true });
  }
}

test('o Intel assume quando nenhum Mac pegou o trabalho', () => {
  for (const result of ['cancelled', 'failure'])
    assert.equal(wait(`echo completed ${result} sem-mac`).saved, 'intel=sim');
});

test('com um Mac no trabalho, o Intel não repete o envio, nem depois de uma falha', () => {
  for (const state of [
    'in_progress - com-mac',
    'completed success com-mac',
    'completed failure com-mac',
    'completed cancelled com-mac',
    'completed skipped sem-mac',
  ])
    assert.equal(wait(`echo ${state}`).saved, 'intel=nao');
});

test('sem resposta até o prazo, o Intel não assume, e a execução avisa', () => {
  for (const answer of ['echo queued - sem-mac', 'exit 1']) {
    const { saved, stdout } = wait(answer);
    assert.equal(saved, 'intel=nao');
    assert.match(stdout, /::warning::/);
  }
});

// Com o trabalho da fila cancelado, o GitHub pulou a reserva todas as vezes em que ela dependia dele.
test('a reserva não depende do trabalho que fica na fila', () => {
  const reserve = readFileSync(WORKFLOW, 'utf8').split('\n  testflight-intel:\n')[1];
  assert.match(reserve, /^ {4}needs: \[simulador, espera\]$/m);
});

// O que vai à revisão sai para todos assim que a Apple aprova.
test('a revisão da App Store só sai da main, em qualquer um dos Macs', () => {
  const workflow = readFileSync(WORKFLOW, 'utf8');
  for (const job of ['testflight', 'testflight-intel']) {
    const condition = workflow.split(`\n  ${job}:\n`)[1].split('\n    steps:')[0];
    assert.match(condition, /^ {6}&& \(!inputs\.loja \|\| github\.ref == 'refs\/heads\/main'\)$/m, job);
  }
});

test('só um pull request interrompe a execução anterior; um envio começado vai até o fim', () => {
  assert.match(
    readFileSync(WORKFLOW, 'utf8'),
    /^ {2}cancel-in-progress: \$\{\{ github\.event_name == 'pull_request' \}\}$/m,
  );
});
