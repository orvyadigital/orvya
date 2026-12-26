<?php

namespace App\Modules\Agreements;

use App\Core\Shared\Money;
use App\Core\Shared\Schemas\Common;
use App\Core\Support\Js;
use App\Core\Validation\Schema;
use App\Core\Validation\Z;

final class Schemas
{
    public static function settings(): Schema
    {
        $amount = static fn (float $min, string $message) => Common::money()->refine(static fn ($v) => Js::number($v) >= $min, $message);

        return Common::partialObject(Z::object([
            'writesEnabled' => Z::boolean(),
            'inboxId' => Z::string()->trim()->regex('/^[1-9][0-9]{0,9}$/D', 'Informe o número da caixa de entrada.')->nullable(),
            'maxInstallments' => Z::coerceNumber('Informe um número.')->int('Informe um número inteiro.')->min(1, 'Mínimo de 1 parcela.')->max(AgreementRules::MAX_AUTHORIZED, 'Máximo de '.AgreementRules::MAX_AUTHORIZED.' parcelas.'),
            'minInstallment' => $amount(5, 'Mínimo de R$ 5,00.'),
            'surchargePct' => Z::coerceNumber('Informe um percentual.')->min(0, 'Mínimo 0')->max(100, 'Máximo 100'),
            'roundTo' => $amount(0.01, 'Mínimo de R$ 0,01.'),
            'firstDueDays' => Z::coerceNumber('Informe um número.')->int('Informe um número inteiro.')->min(1, 'Mínimo de 1 dia.')->max(120, 'Máximo de 120 dias.'),
            'templateId' => Common::optId(), 'accountId' => Common::optId(), 'titleItemId' => Common::optId(), 'responsibleId' => Common::optId(), 'responsibleTeamId' => Common::optId(),
            'webhookUrl' => Z::string()->trim()->max(500, 'Use até 500 caracteres.')->nullable()->transform(static fn ($v) => Js::truthy($v) ? $v : null),
        ]));
    }

    public static function grant(): Schema
    {
        return Z::object(self::conditions());
    }

    public static function decision(): Schema
    {
        return Z::object(['approve' => Z::boolean()] + self::conditions());
    }

    /** @return array<string, Schema> */
    private static function conditions(): array
    {
        return [
            'installments' => Z::array(Z::object([
                'dueDate' => Common::isoDate(),
                'value' => Common::money(),
            ])->transform(static fn ($p) => ['dueDate' => $p['dueDate'], 'cents' => Money::toCents($p['value'])]))->max(AgreementRules::MAX_AUTHORIZED, 'Use até '.AgreementRules::MAX_AUTHORIZED.' parcelas.')->default([]),
            'validDays' => Z::coerceNumber('Informe um número.')->int('Informe um número inteiro.')->min(0, 'Mínimo 0')->max(AgreementAuthorizations::MAX_DAYS, 'Máximo de '.AgreementAuthorizations::MAX_DAYS.' dias.')->default(3),
            'note' => Z::string()->trim()->max(500, 'Use até 500 caracteres.')->optional()->nullable()->transform(static fn ($v) => Js::truthy($v) ? $v : null),
        ];
    }
}
