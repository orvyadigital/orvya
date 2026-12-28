<?php

namespace App\Models;

use App\Core\Database\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * Tabela "WhatsAppQrSession". Gerado por scripts/tools/generate-models.mjs a partir de schema.prisma; não editar.
 *
 * @property string $id
 * @property string $tenantId
 * @property string|null $connectionId
 * @property string $name
 * @property string $secretEnc
 * @property string $state
 * @property string|null $stateReason
 * @property \Illuminate\Support\Carbon $stateAt
 * @property bool $groupsEnabled
 * @property string $acceptedById
 * @property \Illuminate\Support\Carbon $acceptedAt
 * @property \Illuminate\Support\Carbon $createdAt
 * @property \Illuminate\Support\Carbon $updatedAt
 */
class WhatsAppQrSession extends Model
{
    protected $table = 'WhatsAppQrSession';

    protected static ?string $idStrategy = 'cuid';

    protected static bool $tenantScoped = true;

    const CREATED_AT = 'createdAt';

    const UPDATED_AT = 'updatedAt';

    protected $casts = [
        'stateAt' => 'datetime',
        'groupsEnabled' => 'boolean',
        'acceptedAt' => 'datetime',
        'createdAt' => 'datetime',
        'updatedAt' => 'datetime',
    ];

    public function connectionRel(): BelongsTo
    {
        return $this->belongsTo(WhatsAppConnection::class, 'connectionId', 'id');
    }
}
