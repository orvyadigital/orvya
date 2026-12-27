<?php

namespace Tests\Unit;

use App\Models\AgreementSettings;
use App\Modules\Agreements\AgreementLines;
use App\Modules\Agreements\AgreementRefusal;
use App\Modules\Agreements\AgreementRules;
use App\Modules\Agreements\AgreementTools;
use Illuminate\Support\Carbon;
use Tests\TestCase;

class AgreementRulesTest extends TestCase
{
    private static function rules(string $today = '2026-12-26'): AgreementRules
    {
        return AgreementRules::of(new AgreementSettings(['maxInstallments' => 3, 'minInstallment' => '100', 'surchargePct' => '8', 'roundTo' => '5', 'firstDueDays' => 30]), $today);
    }

    public function test_opcoes_com_acrescimo_arredondadas_para_cima_e_com_parcela_minima(): void
    {
        $options = static fn (int $cash) => array_map(static fn ($o) => [$o['parcelas'], $o['valor_parcela_centavos']], self::rules()->options($cash));
        $this->assertSame([[1, 50000], [2, 27000], [3, 18000]], $options(50000));
        // 733,33 + 8% = 792,00 (centavo para cima): 396,00 → 400,00 e 264,00 → 265,00.
        $this->assertSame([[1, 73333], [2, 40000], [3, 26500]], $options(73333));
        // 2 de 100,00 cabem; 3 de 70,00 não.
        $this->assertSame([[1, 18000], [2, 10000]], $options(18000));
        $this->assertSame([[1, 8000]], $options(8000));
    }

    public function test_violacoes(): void
    {
        $rules = self::rules();
        $this->assertSame([], $rules->violations(AgreementRules::schedule('2027-01-25', 3, 18000), 50000));
        $this->assertNotEmpty($rules->violations(AgreementRules::schedule('2027-01-26', 3, 18000), 50000));
        $this->assertNotEmpty($rules->violations(AgreementRules::schedule('2027-01-10', 4, 13500), 50000));
        $this->assertNotEmpty($rules->violations(AgreementRules::schedule('2027-01-10', 2, 9999), 18000));
        $this->assertNotEmpty($rules->violations(AgreementRules::schedule('2027-01-10', 3, 18500), 50000));
        $this->assertNotEmpty($rules->violations(AgreementRules::schedule('2027-01-10', 1, 45000), 50000), 'à vista não tem desconto');
    }

    public function test_datas_no_mesmo_dia_dos_meses_seguintes(): void
    {
        $this->assertSame(['2027-01-31', '2027-02-28', '2027-03-31'], array_column(AgreementRules::schedule('2027-01-31', 3, 18000), 'dueDate'));
        foreach ([
            [['2027-01-10', 18000], ['2027-02-11', 18000]], [['2027-01-10', 18000], ['2027-02-10', 18100]], [['2026-12-26', 18000]],
            [['2027-02-30', 18000]], [['2027-02-10', 18000], ['2027-01-10', 18000]], [['2027-01-10', 0]], [],
        ] as $case) {
            try {
                self::rules()->assertWritable(array_map(static fn ($p) => ['dueDate' => $p[0], 'cents' => $p[1]], $case));
                $this->fail('Aceitou '.json_encode($case));
            } catch (AgreementRefusal $e) {
                $this->assertSame(AgreementRefusal::LIMITS, $e->refusal);
            }
        }
    }

    public function test_linhas_da_tarefa(): void
    {
        $text = AgreementLines::write([['number' => 1, 'dueDate' => '2027-02-08', 'cents' => 118000, 'paidAt' => null], ['number' => 2, 'dueDate' => '2027-03-08', 'cents' => 18000, 'paidAt' => null]]);
        $this->assertSame("PARCELA 01 - VENCIMENTO: 08/02/2027 - VALOR: R$ 1.180,00 - STATUS: PENDENTE\nPARCELA 02 - VENCIMENTO: 08/03/2027 - VALOR: R$ 180,00 - STATUS: PENDENTE", $text);
        $paid = AgreementLines::markPaid($text, 1, '2027-02-08');
        $this->assertStringContainsString('VALOR: R$ 1.180,00 - STATUS: Recebido em 08/02/2027', $paid);
        $this->assertSame($paid, AgreementLines::markPaid($paid, 1, '2027-02-09'), 'o que já mudou fica');
        $this->assertSame([[1, 118000, '2027-02-08'], [2, 18000, null]], array_map(static fn ($p) => [$p['number'], $p['cents'], $p['paidAt']], AgreementLines::read($paid)));
        $note = AgreementLines::note("Vai pagar\nPARCELA 01 - VENCIMENTO: 01/01/2030 - VALOR: R$ 1,00 - STATUS: Recebido", Carbon::parse('2027-01-05T15:00:00Z'));
        $this->assertStringStartsWith('[IA WhatsApp 05/01/2027 12:00] Vai pagar PARCELA 01', $note);
        $this->assertSame([], AgreementLines::read($note));
    }

    /** O atendimento cadastra as ferramentas a partir do documento: ele acompanha o código. */
    public function test_documento_traz_cada_ferramenta_com_descricao_e_parametros(): void
    {
        $doc = (string) file_get_contents(dirname(__DIR__, 3).'/docs/modulos/acordos.md');
        foreach ([...AgreementTools::definitions(), ...AgreementTools::systemDefinitions()] as $tool) {
            $parameters = json_encode($tool['parameters'], JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
            $this->assertStringContainsString("### `{$tool['name']}`\n", $doc);
            $this->assertStringContainsString("> {$tool['description']}\n\n```json\n$parameters\n```", $doc, "Atualize {$tool['name']} em docs/modulos/acordos.md.");
        }
    }
}
