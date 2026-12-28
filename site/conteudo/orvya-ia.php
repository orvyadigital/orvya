<?php
/*
 * Troca as marcas anteriores da IA (a letra A com a faísca e o emblema do Assistente) e o nome antigo pelos do Orvya IA nas
 * páginas, nos artigos e no menu do WordPress
 * (docs/identidade-visual/orvya-ia.md). Os endereços continuam os mesmos.
 *
 *   wp eval-file orvya-ia.php                          só simula: mostra o que muda, sem gravar
 *   wp eval-file orvya-ia.php aplicar <copia.json>     guarda a cópia do que muda e grava
 *   wp eval-file textos.php <copia.json> reverter      devolve o que estava antes
 *
 * As orientações que o escritório escreve ("Assistentes", "assistente padrão", "Assistente do escritório") mantêm o nome.
 */

/** Nome: as frases em que só trocar a palavra ficaria repetido vêm antes. */
const ORVYA_IA_FRASES = [
    'Conheça o Assistente, a IA do Orvya para escritórios de advocacia' => 'Conheça o Orvya IA, a inteligência artificial para escritórios de advocacia',
    'Assistente, a IA do Orvya para advogados e escritórios'            => 'Orvya IA: inteligência artificial para advogados e escritórios',
    'Assistente: a inteligência artificial do Orvya para advogados'     => 'Orvya IA: a inteligência artificial para advogados',
    'Assistente, a IA que trabalha com os dados do seu escritório'      => 'Orvya IA, a inteligência que trabalha com os dados do seu escritório',
    'o Assistente, a IA que conhece'                                    => 'o Orvya IA, que conhece',
    'O Assistente, a IA do Orvya (Beta), resume'                        => 'O Orvya IA (Beta) resume',
    'o Assistente, a IA do Orvya, '                                     => 'o Orvya IA ',
    'Assistente, a IA do Orvya'                                         => 'Orvya IA',
    'O Orvya ganhou o Assistente, uma IA que consulta'                  => 'Conheça o Orvya IA, que consulta',
    ', a IA do Orvya, a leitura'                                        => ', a leitura',
    ', a IA do Orvya, foi'                                              => ' foi',
    'com a IA Assistente'                                               => 'com o Orvya IA',
    'IA Assistente'                                                     => 'Orvya IA',
    'Assistente (IA)'                                                   => 'Orvya IA',
];

function orvya_ia_nome(string $t): string
{
    // A vírgula do aposto só some quando a frase continua; em "Com o Assistente, a IA do Orvya, o escritório" ela fica.
    $t = str_replace('Com o Assistente, a IA do Orvya, ', 'Com o Orvya IA, ', $t);
    $t = strtr($t, ORVYA_IA_FRASES);
    return (string) preg_replace('/\bAssistente\b(?! do escrit)/u', 'Orvya IA', $t);
}

/** Os desenhos da marca, os mesmos do app (frontend/packages/ui/src/components/orvyaIaPaths.ts). */
function orvya_ia_desenhos(): array
{
    static $desenhos = null;
    return $desenhos ??= json_decode((string) file_get_contents(__DIR__ . '/orvya-ia.json'), true);
}

/** Marca num HTML: o logo `horizontal` a partir de 144 px e o `simbolo` a partir de 16, com o traço reforçado abaixo de 24. */
function orvya_ia_marca(string $forma, int $largura, bool $pensando = false): string
{
    $d = orvya_ia_desenhos()[$forma === 'simbolo' && $largura < 24 ? 'reforcado' : $forma];
    $arcos = '';
    foreach ($d['arcos'] as $i => $arco) {
        $arcos .= '<path class="oia-arco oia-a' . ($i + 1) . '" d="' . $arco . '"/>';
    }
    if (isset($d['nome'])) {
        $arcos = '<g transform="' . $d['simbolo'] . '">' . $arcos . '</g>'
            . '<path class="oia-nome" transform="' . $d['nome']['posicao'] . '" d="' . $d['nome']['d'] . '"/>';
    }
    return '<span class="oia"' . ($pensando ? ' data-estado="pensando"' : '') . ' style="width:' . $largura . 'px" aria-hidden="true">'
        . '<svg viewBox="0 0 ' . $d['caixa'] . '" focusable="false">' . $arcos . '</svg></span>';
}

function orvya_ia_conteudo(string $h): string
{
    // A marca anterior: o logo com a faísca dentro do A e a letra sozinha.
    $h = (string) preg_replace_callback(
        '/<span class="oia"( data-estado="pensando")? style="width:(\d+)px" aria-hidden="true"><svg viewBox="0 0 (\S+) [^"]*" focusable="false"><rect class="oia-travessa"(?:(?!<\/svg>).)*<\/svg><\/span>/su',
        fn (array $m) => $m[3] === '100' ? orvya_ia_marca('simbolo', max(16, (int) $m[2]), $m[1] !== '') : orvya_ia_marca('horizontal', max(144, (int) $m[2]), $m[1] !== ''),
        $h,
    );
    // O emblema de antes dela, que ainda está nos cartões da página de planos.
    $h = (string) preg_replace('/<svg [^>]*\bcpt-plan-mark\b.*?<\/svg>/su', orvya_ia_marca('simbolo', 16), $h);
    $emblema = '<span class="cpt-emblem[^>]*>(?:(?!<\/svg>).)*<\/svg><\/span>';
    // No alto do chat desenhado, o logo já é o nome.
    $h = (string) preg_replace("/$emblema\s*<strong class=\"cpt-name\">Assistente<\/strong>/su", orvya_ia_marca('horizontal', 144), $h);
    $h = (string) preg_replace("/(<div class=\"cpt-progress\">)\s*$emblema/su", '$1' . orvya_ia_marca('simbolo', 20, true), $h);
    $h = (string) preg_replace("/$emblema/su", orvya_ia_marca('simbolo', 24), $h);
    $h = (string) preg_replace('/<svg class="cpt-mark".*?<\/svg>/su', orvya_ia_marca('simbolo', 18), $h);
    return orvya_ia_nome($h);
}

if (!defined('ABSPATH')) {
    return;
}

$acao = (string) ($args[0] ?? 'simular');
$destino = (string) ($args[1] ?? '');
if (!in_array($acao, ['simular', 'aplicar'], true) || ($acao === 'aplicar' && ($destino === '' || file_exists($destino)))) {
    WP_CLI::error('Uso: wp eval-file orvya-ia.php [aplicar <copia.json, um arquivo novo>]');
}
kses_remove_filters(); // sem isto, a gravação sem usuário logado apaga os desenhos e as classes do conteúdo

$copia = [];
$mudar = [];
$ids = get_posts(['post_type' => ['page', 'post', 'nav_menu_item'], 'post_status' => ['publish', 'draft', 'private', 'future'], 'numberposts' => -1, 'fields' => 'ids', 'suppress_filters' => true]);
foreach ($ids as $id) {
    $post = get_post($id);
    $campos = ['post_title' => $post->post_title, 'post_excerpt' => $post->post_excerpt, 'post_content' => $post->post_content];
    foreach (array_keys((array) get_post_meta($id)) as $k) {
        if (str_starts_with((string) $k, 'orvya_') && is_string($v = get_post_meta($id, $k, true))) {
            $campos["meta:$k"] = $v;
        }
    }
    $novo = [];
    foreach ($campos as $k => $v) {
        $novo[$k] = $k === 'post_content' ? orvya_ia_conteudo($v) : orvya_ia_nome($v);
        if (str_starts_with($v, '{') || str_starts_with($v, '[')) {
            if (json_decode($v) !== null && json_decode($novo[$k]) === null) {
                WP_CLI::error("página $id: o campo $k deixaria de ser um JSON válido. Nada foi gravado.");
            }
        }
    }
    $mudou = array_filter($novo, fn ($v, $k) => $v !== $campos[$k], ARRAY_FILTER_USE_BOTH);
    if ($mudou) {
        $mudar[$id] = $mudou;
        $copia[$id] = array_intersect_key($campos, $mudou);
        WP_CLI::log("$id $post->post_name: " . implode(', ', array_keys($mudou)));
    }
}
if ($acao === 'simular' || !$mudar) {
    WP_CLI::success('Itens a mudar: ' . count($mudar) . '. Nada foi gravado.');
    return;
}
if (file_put_contents($destino, wp_json_encode($copia, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES)) === false) {
    WP_CLI::error('Não consegui guardar a cópia. Nada foi gravado.');
}
foreach ($mudar as $id => $campos) {
    $post = ['ID' => $id];
    foreach ($campos as $k => $v) {
        if (str_starts_with($k, 'meta:')) {
            update_post_meta($id, substr($k, 5), wp_slash($v));
        } else {
            $post[$k] = $v;
        }
    }
    if (count($post) > 1) {
        $r = wp_update_post(wp_slash($post), true);
        if (is_wp_error($r)) {
            WP_CLI::error("página $id: " . $r->get_error_message());
        }
    }
}
WP_CLI::success('Itens gravados: ' . count($mudar) . ". Para voltar: wp eval-file textos.php $destino reverter");
