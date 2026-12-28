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

test('a marca anterior vira a nova: o logo com 144 px, a letra no mesmo tamanho e o emblema dos planos', () => {
  const antiga = (largura, caixa, estado = '') => `<span class="oia"${estado} style="width:${largura}px" aria-hidden="true"><svg viewBox="0 0 ${caixa}" focusable="false"><rect class="oia-travessa" x="1"/><path class="oia-faisca" d="M0 0"/><path class="oia-letras" d="M1 1"/></svg></span>`;
  const h = trocar('orvya_ia_conteudo', `<i>a</i>${antiga(96, '517.91 129.86')}<i>b</i>${antiga(20, '100 100', ' data-estado="pensando"')}<i>c</i><svg width="14" class="icon cpt-plan-mark" viewBox="0 -84 640 640"><path d="M2 2"/></svg><i>d</i>`);
  assert.doesNotMatch(h, /oia-(travessa|faisca|letras)|cpt-plan-mark/);
  assert.deepEqual([...h.matchAll(/style="width:(\d+)px"/g)].map((m) => m[1]), ['144', '20', '16']);
  assert.match(h, /<i>a<\/i>.*oia-nome.*<i>b<\/i><span class="oia" data-estado="pensando".*<i>c<\/i>.*<i>d<\/i>/);
  assert.equal(h.match(/oia-a1/g).length, 3);
  assert.equal(trocar('orvya_ia_conteudo', h), h, 'rodar de novo não muda nada');
});

test('na central de ajuda, o ícone da coleção vira os quatro arcos', () => {
  const letra = '<path fill="#0D1220" d="M41.5 8.5H58.5Z"/><path fill="#2781F6" d="M48.5 51.09C48.5 50Z"/></svg>';
  const r = spawnSync('php', ['-r', `require '${RAIZ}site/conteudo/central-ajuda.php'; echo orvya_ajuda_marca(stream_get_contents(STDIN));`], { input: `<svg viewBox="0 0 100 100" aria-hidden="true" style="width:16px;height:16px">${letra}<svg viewBox="0 0 100 100" aria-hidden="true">${letra}<b>Orvya IA</b>`, encoding: 'utf8' });
  assert.equal(r.stderr, '');
  const { simbolo, reforcado } = JSON.parse(ler('site/conteudo/orvya-ia.json'));
  const [pequeno, grande] = r.stdout.split('</svg>');
  assert.ok(reforcado.arcos.every((arco) => pequeno.includes(arco)) && simbolo.arcos.every((arco) => grande.includes(arco)));
  assert.equal(r.stdout.match(/fill="#2781F6"/g).length, 2);
  assert.match(r.stdout, /<b>Orvya IA<\/b>$/);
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
    assert.doesNotMatch(ler(`site/tema-orvya-hs/${f}`), /Assistente, a IA|cpt-(emblem|mark|plan-mark|grad|orange)|oia-(letras|faisca|travessa)/, f);
  }
  const marca = JSON.parse(ler('site/conteudo/orvya-ia.json'));
  const app = ler('frontend/packages/ui/src/components/orvyaIaPaths.ts');
  for (const [forma, { arcos }] of Object.entries(marca)) {
    assert.equal(arcos.length, 4);
    assert.ok(arcos.every((arco) => app.includes(arco)), `o desenho «${forma}» é o mesmo do app`);
  }
  assert.ok(app.includes(marca.horizontal.nome.d));
});
