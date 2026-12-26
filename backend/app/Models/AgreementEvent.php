<?php

namespace App\Models;

use App\Core\Database\Casts\JsonValue;
use App\Core\Database\Model;

/**
 * Tabela "AgreementEvent". Gerado por scripts/tools/generate-models.mjs a partir de schema.prisma; não editar.
 *
 * @property string $id
 * @property string $tenantId
 * @property string $dedupeKey
 * @property string $event
 * @property mixed $payload
 * @property string $status
 * @property int $attempts
 * @property \Illuminate\Support\Carbon $nextAttemptAt
 * @property \Illuminate\Support\Carbon|null $deliveredAt
 * @property \Illuminate\Support\Carbon $createdAt
 * @property \Illuminate\Support\Carbon $updatedAt
 */
class AgreementEvent extends Model
{
    protected $table = 'AgreementEvent';

    protected static ?string $idStrategy = 'cuid';

    protected static bool $tenantScoped = true;

    const CREATED_AT = 'createdAt';

    const UPDATED_AT = 'updatedAt';

    protected $casts = [
        'payload' => JsonValue::class,
        'attempts' => 'integer',
        'nextAttemptAt' => 'datetime',
        'deliveredAt' => 'datetime',
        'createdAt' => 'datetime',
        'updatedAt' => 'datetime',
    ];
}
