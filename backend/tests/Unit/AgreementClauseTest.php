<?php

namespace Tests\Unit;

use App\Modules\Agreements\AgreementClause;
use App\Modules\Documents\CleanDocument;
use PHPUnit\Framework\TestCase;
use ZipArchive;

class AgreementClauseTest extends TestCase
{
    /** @param list<string> $runs trechos do parágrafo, como o Word os divide */
    private static function docx(array $runs): string
    {
        $file = (string) tempnam(sys_get_temp_dir(), 'docx');
        $zip = new ZipArchive;
        $zip->open($file, ZipArchive::OVERWRITE);
        $body = implode('', array_map(static fn (string $t) => '<w:r><w:rPr><w:b/></w:rPr><w:t xml:space="preserve">'.htmlspecialchars($t, ENT_XML1).'</w:t></w:r>', $runs));
        $zip->addFromString('word/document.xml', '<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Antes &amp; depois.</w:t></w:r></w:p><w:p>'.$body.'</w:p></w:body></w:document>');
        $zip->close();
        $bytes = (string) file_get_contents($file);
        unlink($file);

        return $bytes;
    }

    public function test_a_frase_das_parcelas_vira_a_de_um_so_vencimento(): void
    {
        $expected = "Antes & depois.\nAcordo no valor total de R$ \${Valor_Total}, que será pago mediante boleto bancário encaminhado no ato da assinatura do presente acordo, com vencimento em \${Primeiro_Vencimento}. Outra frase.";
        foreach ([
            ['Acordo no valor total de R$ ${', 'Valor', '_Total', '}, em ${', 'Qtd_Parcelas', '} parcelas de R$ ${', 'Valor_Parcela', '} cada, com primeiro vencimento em ${', 'Primeiro_Vencimento', '} e as demais no mesmo dia dos meses subsequentes,', ' a serem pagas mediante boleto bancário encaminhado no ato da assinatura do presente acordo. Outra frase.'],
            ['Acordo no valor total de R$ ${Valor_Total}, que será pago em ${Qtd_Parcelas} parcela(s) de R$ ${Valor_Parcela} (${Valor_Parcela_Extenso}), com primeiro vencimento em ${Primeiro_Vencimento} e as demais no mesmo dia dos meses subsequentes, através de boleto bancário', '. Outra frase.'],
        ] as $runs) {
            $this->assertSame($expected, trim(CleanDocument::docxText(AgreementClause::single(self::docx($runs)))));
        }
    }

    public function test_modelo_escrito_de_outro_jeito_nao_muda(): void
    {
        foreach ([
            ['Acordo sem parcelas.'],
            ['Pago em ${Qtd_Parcelas} parcelas, com primeiro vencimento em ${Primeiro_Vencimento}, por transferência.'],
            ['Pago em ${Qtd_Parcelas} parcelas por boleto, com primeiro vencimento em ${Primeiro_Vencimento}, por ${Polo_passivo}.'],
        ] as $runs) {
            $docx = self::docx($runs);
            $this->assertSame($docx, AgreementClause::single($docx));
        }
        $this->assertSame('não é um Word', AgreementClause::single('não é um Word'));
    }
}
