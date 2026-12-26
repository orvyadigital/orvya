<?php

namespace App\Models;

use App\Core\Database\Casts\JsonValue;
use App\Core\Database\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * Tabela "AgreementAuthorization". Gerado por scripts/tools/generate-models.mjs a partir de schema.prisma; não editar.
 *
 * @property string $id
 * @property string $tenantId
 * @property string $matterId
 * @property string $status
 * @property string|null $requestKey
 * @property string|null $conversationId
 * @property string|null $reason
 * @property mixed $requested
 * @property mixed|null $granted
 * @property string|null $note
 * @property string|null $decidedById
 * @property \Illuminate\Support\Carbon|null $decidedAt
 * @property \Illuminate\Support\Carbon|null $expiresAt
 * @property \Illuminate\Support\Carbon|null $usedAt
 * @property \Illuminate\Support\Carbon $createdAt
 * @property \Illuminate\Support\Carbon $updatedAt
 */
class AgreementAuthorization extends Model
{
    protected $table = 'AgreementAuthorization';

    protected static ?string $idStrategy = 'cuid';

    protected static bool $tenantScoped = true;

    const CREATED_AT = 'createdAt';

    const UPDATED_AT = 'updatedAt';

    protected $casts = [
        'requested' => JsonValue::class,
        'granted' => JsonValue::class,
        'decidedAt' => 'datetime',
        'expiresAt' => 'datetime',
        'usedAt' => 'datetime',
        'createdAt' => 'datetime',
        'updatedAt' => 'datetime',
    ];

    public function matter(): BelongsTo
    {
        return $this->belongsTo(Matter::class, 'matterId', 'id');
    }
}
