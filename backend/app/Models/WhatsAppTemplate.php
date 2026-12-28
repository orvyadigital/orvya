<?php

namespace App\Models;

use App\Core\Database\Casts\JsonValue;
use App\Core\Database\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * Tabela "WhatsAppTemplate". Gerado por scripts/tools/generate-models.mjs a partir de schema.prisma; não editar.
 *
 * @property string $id
 * @property string $tenantId
 * @property string $connectionId
 * @property string $metaId
 * @property string $name
 * @property string $language
 * @property string $category
 * @property string $status
 * @property string $parameterFormat
 * @property mixed $components
 * @property string|null $rejectedReason
 * @property \Illuminate\Support\Carbon $createdAt
 * @property \Illuminate\Support\Carbon $updatedAt
 */
class WhatsAppTemplate extends Model
{
    protected $table = 'WhatsAppTemplate';

    protected static ?string $idStrategy = 'cuid';

    protected static bool $tenantScoped = true;

    const CREATED_AT = 'createdAt';

    const UPDATED_AT = 'updatedAt';

    protected $casts = [
        'components' => JsonValue::class,
        'createdAt' => 'datetime',
        'updatedAt' => 'datetime',
    ];

    public function connectionRel(): BelongsTo
    {
        return $this->belongsTo(WhatsAppConnection::class, 'connectionId', 'id');
    }
}
