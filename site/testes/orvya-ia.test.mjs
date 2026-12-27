import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { test } from 'node:test';
import { ler, RAIZ } from './apoio.mjs';

/** Roda as funções de site/conteudo/orvya-ia.php fora do WordPress. */
const trocar = (funcao, texto) => {
  const r = spawnSync('php', ['-r', `require '${RAIZ}site/conteudo/orvya-ia.php'; echo ${funcao}(stream_get_contents(STDIN));`], { input: texto, encoding: 'utf8' });
  assert.equal(r.stderr, '');
  return r.stdout;
};

test('o nome da IA muda, e as orientações do escritório continuam «assistentes»', () => {
  for (const [antes, depois] of [
    ['Com o Assistente, a IA do Orvya, o escritório anda.', 'Com o Orvya IA, o escritório anda.'],
    ['Com IA Assistente', 'Com Orvya IA'],
    ['Em Configurações › Assistente você cria assistentes.', 'Em Configurações › Orvya IA você cria assistentes.'],
    ['Assistente do escritório, Assistentes e assistente padrão', 'Assistente do escritório, Assistentes e assistente padrão'],
  ]) {
    assert.equal(trocar('orvya_ia_nome', antes), depois);
    assert.equal(trocar('orvya_ia_nome', depois), depois, 'rodar de novo não muda nada');
  }
});

test('o emblema antigo vira a marca nova, sem levar o texto em volta', () => {
  const emblema = '<span class="cpt-emblem" style="width:24px"><svg><path d="M0 0"/></svg></span>';
  const h = trocar('orvya_ia_conteudo', `${emblema} <strong class="cpt-name">Assistente</strong><p>Antes</p><div class="cpt-progress">${emblema}</div><p>Depois</p><svg class="cpt-mark"><path/></svg><b>Assistente</b>`);
  assert.doesNotMatch(h, /cpt-emblem|cpt-mark|cpt-name|Assistente/);
  assert.equal(h.match(/class="oia"/g).length, 3);
  assert.equal(h.match(/data-estado="pensando"/g).length, 1);
  assert.match(h, /<p>Antes<\/p>.*<p>Depois<\/p>.*<b>Orvya IA<\/b>/);
});

test('o site não guarda o nome, o emblema nem o degradê antigos', () => {
  const tema = readdirSync(`${RAIZ}site/tema-orvya-hs`, { recursive: true }).filter((f) => /\.(php|css|svg)$/.test(f));
  for (const f of tema) {
    assert.doesNotMatch(ler(`site/tema-orvya-hs/${f}`), /Assistente, a IA|cpt-(emblem|mark|grad|orange)/, f);
  }
  const marca = JSON.parse(ler('site/conteudo/orvya-ia.json'));
  const app = ler('frontend/packages/ui/src/components/orvyaIaPaths.ts');
  for (const forma of ['horizontal', 'letra']) {
    assert.ok(app.includes(marca[forma].letras) && app.includes(marca[forma].faisca), `o desenho «${forma}» é o mesmo do app`);
  }
});
