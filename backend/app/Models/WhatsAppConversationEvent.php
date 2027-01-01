<?php

namespace App\Models;

use App\Core\Database\Casts\JsonValue;
use App\Core\Database\Casts\PgArray;
use App\Core\Database\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * Tabela "WhatsAppConversationEvent". Gerado por scripts/tools/generate-models.mjs a partir de schema.prisma; não editar.
 *
 * @property string $id
 * @property string $tenantId
 * @property string $conversationId
 * @property string|null $userId
 * @property string $type
 * @property string|null $body
 * @property array $mentionIds
 * @property mixed|null $payload
 * @property \Illuminate\Support\Carbon $createdAt
 */
class WhatsAppConversationEvent extends Model
{
    protected $table = 'WhatsAppConversationEvent';

    protected static ?string $idStrategy = 'cuid';

    protected static bool $tenantScoped = true;

    const CREATED_AT = 'createdAt';

    const UPDATED_AT = null;

    protected $casts = [
        'mentionIds' => PgArray::class,
        'payload' => JsonValue::class,
        'createdAt' => 'datetime',
    ];

    public function conversation(): BelongsTo
    {
        return $this->belongsTo(WhatsAppConversation::class, 'conversationId', 'id');
    }
}
