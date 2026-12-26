<?php

namespace App\Modules\Agreements;

use App\Core\Shared\Dates;
use App\Core\Shared\Money;
use App\Models\AgreementSettings;
use App\Modules\Activities\ActivityUtils;

/**
 * Regras de valor e data dos acordos, em centavos inteiros e datas puras (AAAA-MM-DD). Os números vêm da configuração do
 * escritório. Uma proposta é uma lista de parcelas `{dueDate, cents}`, na ordem.
 *
 * O modelo de documento do escritório só descreve parcelas de mesmo valor, no mesmo dia dos meses seguintes: o que foge
 * disso não é proposto nem autorizado, porque o texto assinado não corresponderia às parcelas.
 */
final readonly class AgreementRules
{
    /** Acima disto nem a equipe autoriza por aqui. */
    public const MAX_AUTHORIZED = 24;

    private function __construct(
        public int $maxInstallments,
        public int $minCents,
        public int $surchargeBps,
        public int $roundCents,
        public int $firstDueDays,
        public string $today,
    ) {}

    public static function of(AgreementSettings $s, ?string $today = null): self
    {
        return new self($s->maxInstallments, Money::toCents($s->minInstallment), Money::toCents($s->surchargePct), max(1, Money::toCents($s->roundTo)), $s->firstDueDays, $today ?? ActivityUtils::spToday());
    }

    /** Valor de cada parcela para `$count` vezes: à vista, o próprio valor; parcelado, com acréscimo e arredondado para cima. */
    public function installmentCents(int $cashCents, int $count): int
    {
        if ($count <= 1) {
            return $cashCents;
        }
        $total = intdiv($cashCents * (10000 + $this->surchargeBps) + 9999, 10000);

        return self::ceilTo(self::ceilDiv($total, $count), $this->roundCents);
    }

    /**
     * As propostas prontas que cabem nas regras: à vista e parceladas.
     *
     * @return list<array{parcelas: int, valor_parcela_centavos: int, valor_parcela: string, total_centavos: int, total: string}>
     */
    public function options(int $cashCents): array
    {
        $out = [];
        for ($n = 1; $n <= $this->maxInstallments; $n++) {
            $each = $this->installmentCents($cashCents, $n);
            if ($each <= 0 || ($n > 1 && $each < $this->minCents)) {
                continue;
            }
            $out[] = ['parcelas' => $n, 'valor_parcela_centavos' => $each, 'valor_parcela' => self::brl($each), 'total_centavos' => $each * $n, 'total' => self::brl($each * $n)];
        }

        return $out;
    }

    public function lastFirstDue(): string
    {
        return ActivityUtils::addDaysIso($this->today, $this->firstDueDays);
    }

    public function earliestFirstDue(): string
    {
        return ActivityUtils::addDaysIso($this->today, 1);
    }

    /**
     * O que nenhuma autorização resolve: datas e valores que não formam um acordo que o modelo saiba escrever.
     *
     * @param  list<array{dueDate: string, cents: int}>  $installments
     */
    public function assertWritable(array $installments): void
    {
        $count = count($installments);
        if ($count < 1 || $count > self::MAX_AUTHORIZED) {
            throw self::outside('informe as parcelas, de 1 a '.self::MAX_AUTHORIZED.'.');
        }
        foreach ($installments as $i => $p) {
            $n = $i + 1;
            if (! Dates::isValidISODate($p['dueDate'])) {
                throw self::outside("o vencimento da parcela $n precisa ser uma data certa, no formato AAAA-MM-DD.");
            }
            if ($p['dueDate'] <= $this->today) {
                throw self::outside("o vencimento da parcela $n precisa ser depois de hoje.");
            }
            if ($i > 0 && $p['dueDate'] <= $installments[$i - 1]['dueDate']) {
                throw self::outside('os vencimentos precisam estar em ordem.');
            }
            // A Efí e o cadastro de cobranças recusam boleto abaixo de R$ 5,00.
            if ($p['cents'] < 500) {
                throw self::outside("o valor da parcela $n é menor que o mínimo do boleto, de R$ 5,00.");
            }
        }
        if (count(array_unique(array_column($installments, 'cents'))) > 1) {
            throw self::outside('as parcelas precisam ter o mesmo valor, porque o termo do escritório só prevê parcelas iguais.');
        }
        foreach ($installments as $i => $p) {
            if ($p['dueDate'] !== self::monthly($installments[0]['dueDate'], $i)) {
                throw self::outside('as parcelas vencem no mesmo dia dos meses seguintes. A parcela '.($i + 1).' deve vencer em '.self::br(self::monthly($installments[0]['dueDate'], $i)).'.');
            }
        }
    }

    /**
     * O que está fora do limite e só uma autorização da equipe libera.
     *
     * @param  list<array{dueDate: string, cents: int}>  $installments
     * @return list<string>
     */
    public function violations(array $installments, ?int $cashCents): array
    {
        $count = count($installments);
        $total = array_sum(array_column($installments, 'cents'));
        $out = [];
        if ($count > $this->maxInstallments) {
            $out[] = "o máximo é de {$this->maxInstallments} parcelas";
        }
        foreach ($count > 1 ? $installments : [] as $p) {
            if ($p['cents'] < $this->minCents) {
                $out[] = 'a parcela mínima é de '.self::brl($this->minCents);
                break;
            }
        }
        if ($installments[0]['dueDate'] > $this->lastFirstDue()) {
            $out[] = "a primeira parcela vence em até {$this->firstDueDays} dias, no máximo em ".self::br($this->lastFirstDue());
        }
        if ($cashCents === null) {
            $out[] = 'o processo não tem valor de referência';
        } elseif ($total !== $this->installmentCents($cashCents, $count) * $count) {
            $expected = $this->installmentCents($cashCents, $count);
            $out[] = $count > $this->maxInstallments ? 'a soma das parcelas não tem valor previsto' : 'a soma das parcelas precisa ser '.self::brl($expected * $count).", em $count de ".self::brl($expected);
        }

        return $out;
    }

    /** Vencimento da parcela `$offset` meses depois da primeira; no mês mais curto, o último dia. */
    public static function monthly(string $first, int $offset): string
    {
        return ActivityUtils::pureDate($first)->addMonthsNoOverflow($offset)->format('Y-m-d');
    }

    /** @return list<array{dueDate: string, cents: int}> */
    public static function schedule(string $first, int $count, int $cents): array
    {
        return array_map(static fn (int $i) => ['dueDate' => self::monthly($first, $i), 'cents' => $cents], range(0, max(0, $count - 1)));
    }

    public static function brl(int $cents): string
    {
        return 'R$ '.number_format(intdiv($cents, 100), 0, ',', '.').','.str_pad((string) ($cents % 100), 2, '0', STR_PAD_LEFT);
    }

    public static function br(string $iso): string
    {
        return implode('/', array_reverse(explode('-', substr($iso, 0, 10))));
    }

    private static function ceilDiv(int $a, int $b): int
    {
        return intdiv($a + $b - 1, $b);
    }

    private static function ceilTo(int $value, int $step): int
    {
        return self::ceilDiv($value, $step) * $step;
    }

    private static function outside(string $sentence): AgreementRefusal
    {
        return new AgreementRefusal(AgreementRefusal::LIMITS, $sentence);
    }
}
