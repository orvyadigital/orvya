<?php

namespace App\Modules\Agreements;

use App\Core\Shared\Money;
use Illuminate\Support\Carbon;

/**
 * As linhas de parcela na descrição da tarefa de acordo, no padrão que o escritório já usa e que o atendimento lê:
 * `PARCELA 01 - VENCIMENTO: 08/02/2027 - VALOR: R$ 180,00 - STATUS: PENDENTE`.
 */
final class AgreementLines
{
    /** Anotações do assistente por acordo e por dia. */
    public const NOTES_PER_DAY = 5;

    private const LINE = '/^\s*PARC(?:ELA|\.)?\s*(\d+)\b.*?VENC(?:IMENTO|\.)?\s*:\s*(\S+).*?VALOR\s*:\s*R\$\s*([\d.]+,\d{2}).*?STATUS\s*:\s*(.*)$/iu';

    /** @param iterable<array{number: int, dueDate: string, cents: int, paidAt: ?string}> $installments */
    public static function write(iterable $installments): string
    {
        $lines = [];
        foreach ($installments as $p) {
            $lines[] = sprintf('PARCELA %02d - VENCIMENTO: %s - VALOR: %s - STATUS: %s', $p['number'], AgreementRules::br($p['dueDate']), AgreementRules::brl($p['cents']), $p['paidAt'] ? self::received($p['paidAt']) : 'PENDENTE');
        }

        return implode("\n", $lines);
    }

    /**
     * Parcelas escritas na descrição, inclusive nos formatos antigos do escritório. Vencimento "IMEDIATO" (valor já
     * bloqueado) volta sem data.
     *
     * @return list<array{number: int, dueDate: ?string, cents: int, paid: bool, paidAt: ?string}>
     */
    public static function read(?string $description): array
    {
        $out = [];
        foreach (preg_split('/\R/u', (string) $description) ?: [] as $line) {
            if (! preg_match(self::LINE, $line, $m)) {
                continue;
            }
            $paid = preg_match('/recebid[oa]|pag[oa]\b/iu', $m[4]) === 1;
            $out[] = ['number' => (int) $m[1], 'dueDate' => self::iso($m[2]), 'cents' => Money::toCents(Money::parseBRL($m[3])), 'paid' => $paid, 'paidAt' => $paid ? self::iso($m[4]) : null];
        }

        return $out;
    }

    /** Marca a parcela como recebida. Linha que a equipe já mudou, ou que não existe mais, fica como está. */
    public static function markPaid(string $description, int $number, string $paidAt): string
    {
        $lines = explode("\n", $description);
        foreach ($lines as $i => $line) {
            if (preg_match(self::LINE, $line, $m) && (int) $m[1] === $number) {
                $lines[$i] = (string) preg_replace('/(STATUS\s*:\s*)PENDENTE\s*$/iu', '${1}'.self::received($paidAt), $line);
                break;
            }
        }

        return implode("\n", $lines);
    }

    /** Uma linha de anotação do assistente, sem nada que possa ser lido como parcela ou telefone do devedor. */
    public static function note(string $text, Carbon $now): string
    {
        $clean = trim((string) preg_replace('/\s+/u', ' ', (string) preg_replace('/[\p{Cc}\p{Cf}]+/u', ' ', $text)));
        $clean = (string) preg_replace('/(VENCIMENTO|VENC\.?|VALOR|STATUS)\s*:/iu', '$1', $clean);
        $clean = (string) preg_replace('/Tel\.\s*Devedor\s*:/iu', 'Tel. devedor', $clean);

        return self::notePrefix($now).$now->copy()->timezone('America/Sao_Paulo')->format(' H:i').'] '.$clean;
    }

    public static function notesToday(string $description, Carbon $now): int
    {
        return substr_count($description, self::notePrefix($now));
    }

    private static function notePrefix(Carbon $now): string
    {
        return '[IA WhatsApp '.$now->copy()->timezone('America/Sao_Paulo')->format('d/m/Y');
    }

    private static function received(string $iso): string
    {
        return 'Recebido em '.AgreementRules::br($iso);
    }

    private static function iso(string $text): ?string
    {
        return preg_match('#(\d{2})/(\d{2})/(\d{4})#', $text, $m) && checkdate((int) $m[2], (int) $m[1], (int) $m[3]) ? "$m[3]-$m[2]-$m[1]" : null;
    }
}
