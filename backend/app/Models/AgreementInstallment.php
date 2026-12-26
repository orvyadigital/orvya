<?php

namespace App\Models;

use App\Core\Database\Casts\DecimalValue;
use App\Core\Database\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * Tabela "AgreementInstallment". Gerado por scripts/tools/generate-models.mjs a partir de schema.prisma; não editar.
 *
 * @property string $id
 * @property string $tenantId
 * @property string $agreementId
 * @property int $number
 * @property \Illuminate\Support\Carbon $dueDate
 * @property string $value
 * @property string $status
 * @property \Illuminate\Support\Carbon|null $paidAt
 * @property string $chargeRef
 * @property string|null $chargeId
 * @property \Illuminate\Support\Carbon|null $chargeRequestedAt
 * @property \Illuminate\Support\Carbon|null $chargeIssuedAt
 * @property \Illuminate\Support\Carbon $createdAt
 * @property \Illuminate\Support\Carbon $updatedAt
 */
class AgreementInstallment extends Model
{
    protected $table = 'AgreementInstallment';

    protected static ?string $idStrategy = 'cuid';

    protected static bool $tenantScoped = true;

    const CREATED_AT = 'createdAt';

    const UPDATED_AT = 'updatedAt';

    protected $casts = [
        'number' => 'integer',
        'dueDate' => 'date',
        'value' => DecimalValue::class,
        'paidAt' => 'date',
        'chargeRequestedAt' => 'datetime',
        'chargeIssuedAt' => 'datetime',
        'createdAt' => 'datetime',
        'updatedAt' => 'datetime',
    ];

    public function agreement(): BelongsTo
    {
        return $this->belongsTo(Agreement::class, 'agreementId', 'id');
    }
}
