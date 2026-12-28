<?php
/*
 * Troca a marca do Orvya IA nas páginas prontas da central de ajuda, que ficam na hospedagem do site
 * (docs/identidade-visual/orvya-ia.md). Precisa de orvya-ia.php e orvya-ia.json na mesma pasta, fora da pasta pública.
 *
 *   php central-ajuda.php <pasta das páginas>            só simula: mostra o que muda, sem gravar
 *   php central-ajuda.php <pasta das páginas> aplicar    grava; antes, copie a pasta para o S3
 */
require_once __DIR__ . '/orvya-ia.php';

/** O ícone da coleção: a letra A em Tinta e a faísca em azul viram os quatro arcos, no traço que o tamanho pede. */
function orvya_ajuda_marca(string $h): string
{
    return (string) preg_replace_callback(
        '/(<svg viewBox="0 0 100 100"[^>]*>)<path fill="#0D1220" d="M41\.5 8\.5[^"]*"\/><path fill="#2781F6" d="M48\.5 51\.09[^"]*"\/><\/svg>/u',
        function (array $m): string {
            $tamanho = preg_match('/width:(\d+)px/', $m[1], $w) ? (int) $w[1] : 24;
            $arcos = '';
            foreach (orvya_ia_desenhos()[$tamanho < 24 ? 'reforcado' : 'simbolo']['arcos'] as $i => $arco) {
                $arcos .= '<path fill="' . ($i === 0 ? '#2781F6' : '#0D1220') . '" d="' . $arco . '"/>';
            }
            return $m[1] . $arcos . '</svg>';
        },
        $h,
    );
}

if (PHP_SAPI !== 'cli' || realpath((string) ($argv[0] ?? '')) !== __FILE__) {
    return;
}

$pasta = (string) ($argv[1] ?? '');
$acao = (string) ($argv[2] ?? 'simular');
if (!is_dir($pasta) || !in_array($acao, ['simular', 'aplicar'], true)) {
    fwrite(STDERR, "Uso: php central-ajuda.php <pasta das páginas> [aplicar]\n");
    exit(1);
}
$mudou = 0;
foreach (new RecursiveIteratorIterator(new RecursiveDirectoryIterator($pasta, FilesystemIterator::SKIP_DOTS)) as $arquivo) {
    $caminho = $arquivo->getPathname();
    if (!$arquivo->isFile() || $arquivo->isLink() || strtolower($arquivo->getExtension()) !== 'html') {
        continue;
    }
    $antes = (string) file_get_contents($caminho);
    $depois = orvya_ajuda_marca($antes);
    if ($depois === $antes) {
        continue;
    }
    if ($depois === '') {
        fwrite(STDERR, "$caminho: a troca falhou; nada foi gravado neste arquivo.\n");
        exit(1);
    }
    $mudou++;
    echo $caminho, "\n";
    if (is_file("$caminho.gz") || is_file("$caminho.br")) {
        echo "  há uma cópia comprimida ao lado: refaça-a.\n";
    }
    if ($acao === 'aplicar') {
        // Num temporário e renomeado: quem abre a página nunca a recebe pela metade.
        $novo = "$caminho.novo";
        if (file_put_contents($novo, $depois) !== strlen($depois) || !chmod($novo, fileperms($caminho) & 0777) || !rename($novo, $caminho)) {
            @unlink($novo);
            fwrite(STDERR, "$caminho: não consegui gravar.\n");
            exit(1);
        }
    }
}
echo $acao === 'aplicar' ? "Páginas gravadas: $mudou.\n" : "Páginas a mudar: $mudou. Nada foi gravado.\n";
