<?php

namespace App\Models;

use App\Core\Database\Casts\DecimalValue;
use App\Core\Database\Model;

/**
 * Tabela "AgreementSettings". Gerado por scripts/tools/generate-models.mjs a partir de schema.prisma; não editar.
 *
 * @property string $id
 * @property string $tenantId
 * @property bool $writesEnabled
 * @property string|null $keyHash
 * @property \Illuminate\Support\Carbon|null $keyCreatedAt
 * @property string|null $keyCreatedById
 * @property string|null $inboxId
 * @property string|null $technicalUserId
 * @property int $maxInstallments
 * @property string $minInstallment
 * @property string $surchargePct
 * @property string $roundTo
 * @property int $firstDueDays
 * @property string|null $templateId
 * @property string|null $accountId
 * @property string|null $titleItemId
 * @property string|null $responsibleId
 * @property string|null $responsibleTeamId
 * @property string|null $webhookUrl
 * @property string|null $webhookSecretEnc
 * @property \Illuminate\Support\Carbon $createdAt
 * @property \Illuminate\Support\Carbon $updatedAt
 */
class AgreementSettings extends Model
{
    protected $table = 'AgreementSettings';

    protected static ?string $idStrategy = 'cuid';

    protected static bool $tenantScoped = true;

    const CREATED_AT = 'createdAt';

    const UPDATED_AT = 'updatedAt';

    protected $casts = [
        'writesEnabled' => 'boolean',
        'keyCreatedAt' => 'datetime',
        'maxInstallments' => 'integer',
        'minInstallment' => DecimalValue::class,
        'surchargePct' => DecimalValue::class,
        'roundTo' => DecimalValue::class,
        'firstDueDays' => 'integer',
        'createdAt' => 'datetime',
        'updatedAt' => 'datetime',
    ];
}
