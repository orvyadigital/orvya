<?php

namespace App\Models;

use App\Core\Database\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * Tabela "WhatsAppConversationState". Gerado por scripts/tools/generate-models.mjs a partir de schema.prisma; não editar.
 *
 * @property string $id
 * @property string $tenantId
 * @property string $conversationId
 * @property string $userId
 * @property \Illuminate\Support\Carbon|null $pinnedAt
 * @property \Illuminate\Support\Carbon|null $favoriteAt
 * @property \Illuminate\Support\Carbon|null $mutedUntil
 * @property bool $markedUnread
 * @property \Illuminate\Support\Carbon $createdAt
 * @property \Illuminate\Support\Carbon $updatedAt
 */
class WhatsAppConversationState extends Model
{
    protected $table = 'WhatsAppConversationState';

    protected static ?string $idStrategy = 'cuid';

    protected static bool $tenantScoped = true;

    const CREATED_AT = 'createdAt';

    const UPDATED_AT = 'updatedAt';

    protected $casts = [
        'pinnedAt' => 'datetime',
        'favoriteAt' => 'datetime',
        'mutedUntil' => 'datetime',
        'markedUnread' => 'boolean',
        'createdAt' => 'datetime',
        'updatedAt' => 'datetime',
    ];

    public function conversation(): BelongsTo
    {
        return $this->belongsTo(WhatsAppConversation::class, 'conversationId', 'id');
    }
}
