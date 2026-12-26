<?php

namespace App\Modules\Agreements;

use App\Core\Shared\Money;
use App\Models\Agreement;
use App\Models\AgreementAuthorization;
use App\Models\AgreementInstallment;
use App\Modules\Activities\ActivityUtils;

/** O acordo e a autorização como o assistente os lê: frases curtas, sem dado pessoal. */
final class AgreementView
{
    public const STATUS = [
        'PREPARING' => 'em preparo', 'AWAITING_SIGNATURE' => 'aguardando assinatura', 'SIGNED' => 'assinado', 'SETTLED' => 'assinado e quitado',
        'BROKEN' => 'assinado e não cumprido', 'DECLINED' => 'recusado', 'EXPIRED' => 'expirado', 'CANCELED' => 'cancelado',
    ];

    /** @return array<string, mixed> */
    public static function summary(Agreement $a): array
    {
        return [
            'acordo_id' => $a->id, 'feito_por' => 'assistente', 'situacao' => self::STATUS[$a->status] ?? $a->status,
            'total' => AgreementRules::brl(Money::toCents($a->total)),
            'parcelas' => $a->installments->sortBy('number')->map(self::installment(...))->values()->all(),
        ];
    }

    /** @return array{numero: int, vencimento: string, valor: string, valor_centavos: int, situacao: string} */
    public static function installment(AgreementInstallment $p): array
    {
        $due = (string) ActivityUtils::isoOf($p->dueDate);

        return [
            'numero' => $p->number, 'vencimento' => $due, 'valor' => AgreementRules::brl(Money::toCents($p->value)), 'valor_centavos' => Money::toCents($p->value),
            'situacao' => $p->status === 'PAID' ? 'paga'.($p->paidAt ? ' em '.AgreementRules::br((string) ActivityUtils::isoOf($p->paidAt)) : '') : ($due < ActivityUtils::spToday() ? 'vencida' : 'pendente'),
        ];
    }

    /** @return array<string, mixed> */
    public static function authorization(AgreementAuthorization $a): array
    {
        return [
            'vale_ate' => $a->expiresAt?->timezone('America/Sao_Paulo')->format('d/m/Y H:i'),
            'parcelas_autorizadas' => self::proposal((array) $a->granted),
        ];
    }

    /** @param array<int, mixed> $installments @return list<array{vencimento: string, valor_centavos: int, valor: string}> */
    public static function proposal(array $installments): array
    {
        return array_map(static fn ($p) => ['vencimento' => (string) $p['dueDate'], 'valor_centavos' => (int) $p['cents'], 'valor' => AgreementRules::brl((int) $p['cents'])], array_values($installments));
    }
}
