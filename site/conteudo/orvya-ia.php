<?php
/*
 * Troca o nome e a marca do Assistente pelos do Orvya IA nas páginas, nos artigos e no menu do WordPress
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

/** Desenho da marca num HTML: `letra` de 16 a 31 px e o logo horizontal a partir de 96 px. */
function orvya_ia_marca(string $forma, int $largura, bool $pensando = false): string
{
    static $desenhos = null;
    $desenhos ??= json_decode((string) file_get_contents(__DIR__ . '/orvya-ia.json'), true);
    $d = $desenhos[$forma];
    return '<span class="oia"' . ($pensando ? ' data-estado="pensando"' : '') . ' style="width:' . $largura . 'px" aria-hidden="true">'
        . '<svg viewBox="0 0 ' . $d['caixa'] . '" focusable="false"><rect class="oia-travessa" ' . $d['travessa'] . '/>'
        . '<path class="oia-faisca" d="' . $d['faisca'] . '"/><path class="oia-letras" d="' . $d['letras'] . '"/></svg></span>';
}

function orvya_ia_conteudo(string $h): string
{
    $emblema = '<span class="cpt-emblem[^>]*>(?:(?!<\/svg>).)*<\/svg><\/span>';
    // No alto do chat desenhado, o logo já é o nome.
    $h = (string) preg_replace("/$emblema\s*<strong class=\"cpt-name\">Assistente<\/strong>/su", orvya_ia_marca('horizontal', 96), $h);
    $h = (string) preg_replace("/(<div class=\"cpt-progress\">)\s*$emblema/su", '$1' . orvya_ia_marca('letra', 20, true), $h);
    $h = (string) preg_replace("/$emblema/su", orvya_ia_marca('letra', 24), $h);
    $h = (string) preg_replace('/<svg class="cpt-mark".*?<\/svg>/su', orvya_ia_marca('letra', 18), $h);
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
