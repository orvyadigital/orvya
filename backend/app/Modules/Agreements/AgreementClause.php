<?php

namespace App\Modules\Agreements;

use App\Modules\Documents\CleanDocument;
use DOMDocument;
use DOMElement;
use DOMXPath;
use ZipArchive;

/**
 * A cláusula de pagamento do termo. O modelo do escritório descreve parcelas ("em N parcelas de R$ X cada, com primeiro
 * vencimento em D e as demais no mesmo dia dos meses subsequentes"); na parcela única, a frase sai com um só vencimento.
 */
final class AgreementClause
{
    private const WORD = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';

    private const SINGLE = ', que será pago mediante boleto bancário encaminhado no ato da assinatura do presente acordo, com vencimento em ${Primeiro_Vencimento}';

    /** Da quantidade de parcelas ao fim da frase. */
    private const INSTALLMENTS = '/,?\s*(?:(?:que\s+será|a\s+ser)\s+pago\s+)?em\s+\$\{Qtd_Parcelas\}[^.]*/u';

    /** As variáveis que a frase da parcela única dispensa ou repete; com outra no trecho, o modelo fica como está. */
    private const REPLACED = ['Qtd_Parcelas', 'Valor_Parcela', 'Valor_Parcela_Extenso', 'Primeiro_Vencimento', 'Vencimentos'];

    /** O modelo com a frase da parcela única. Se ele descreve o pagamento de outro jeito, volta como veio. */
    public static function single(string $docx): string
    {
        $path = tempnam(sys_get_temp_dir(), 'docx');
        if ($path === false) {
            return $docx;
        }
        try {
            file_put_contents($path, $docx);
            $zip = new ZipArchive;
            if ($zip->open($path) !== true) {
                return $docx;
            }
            $xml = self::rewrite((string) CleanDocument::part($zip, 'word/document.xml'));
            if ($xml === null) {
                $zip->close();

                return $docx;
            }
            $zip->addFromString('word/document.xml', $xml);

            return $zip->close() ? (string) file_get_contents($path) : $docx;
        } finally {
            @unlink($path);
        }
    }

    private static function rewrite(string $xml): ?string
    {
        $dom = new DOMDocument;
        if ($xml === '' || ! @$dom->loadXML($xml, LIBXML_NONET)) {
            return null;
        }
        $xpath = new DOMXPath($dom);
        $xpath->registerNamespace('w', self::WORD);
        $changed = false;
        foreach ($xpath->query('//w:p') ?: [] as $paragraph) {
            $texts = array_values(array_filter(iterator_to_array($xpath->query('.//w:t', $paragraph) ?: []), static fn ($n) => $n instanceof DOMElement));
            $changed = self::replace($texts) || $changed;
        }

        return $changed ? (string) $dom->saveXML() : null;
    }

    /**
     * Troca a frase entre os trechos do parágrafo, que o Word divide pela formatação. O texto novo fica no último trecho
     * tocado, depois do destaque do valor.
     *
     * @param  list<DOMElement>  $texts
     */
    private static function replace(array $texts): bool
    {
        $all = implode('', array_map(static fn (DOMElement $t) => $t->textContent, $texts));
        if (preg_match(self::INSTALLMENTS, $all, $m, PREG_OFFSET_CAPTURE) !== 1) {
            return false;
        }
        [$sentence, $start] = $m[0];
        preg_match_all('/\$\{([^}]*)\}/u', $sentence, $used);
        if (! str_contains($sentence, 'boleto') || ! in_array('Primeiro_Vencimento', $used[1], true) || array_diff($used[1], self::REPLACED) !== []) {
            return false;
        }
        $sentence = rtrim($sentence);
        $end = $start + strlen($sentence);
        $at = 0;
        foreach ($texts as $text) {
            $value = $text->textContent;
            [$from, $at] = [$at, $at + strlen($value)];
            if ($at <= $start || $from >= $end) {
                continue;
            }
            $before = substr($value, 0, max(0, $start - $from));
            $after = $at >= $end ? self::SINGLE.substr($value, $end - $from) : '';
            $text->textContent = $before.$after;
            $text->setAttributeNS('http://www.w3.org/XML/1998/namespace', 'xml:space', 'preserve');
        }

        return true;
    }
}
