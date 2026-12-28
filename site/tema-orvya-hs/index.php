<?php
/**
 * Modelo de reserva.
 */
if (!defined('ABSPATH')) {
    exit;
}
get_header();
$busca = is_search();
$termo = $busca ? trim(get_search_query(false)) : '';
get_template_part('parts/listing', null, [
    'title'   => $busca ? ($termo !== '' ? 'Resultados para “' . $termo . '”' : 'Busca no Orvya') : 'Conteúdos',
    'trail'   => [[$busca ? 'Busca' : 'Conteúdos', '']],
    'heading' => $busca ? 'Páginas e artigos' : 'Artigos',
    'empty'   => $busca ? 'Nada encontrado para essa busca. Tente outra palavra ou escolha um tema acima.' : 'Nenhum artigo encontrado.',
]);
get_footer();
