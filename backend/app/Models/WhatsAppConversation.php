<?php

namespace App\Models;

use App\Core\Database\Casts\PgArray;
use App\Core\Database\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;

/**
 * Tabela "WhatsAppConversation". Gerado por scripts/tools/generate-models.mjs a partir de schema.prisma; não editar.
 *
 * @property string $id
 * @property string $tenantId
 * @property string $connectionId
 * @property string|null $waId
 * @property string|null $bsuid
 * @property string|null $profileName
 * @property bool $nameFromAgenda
 * @property string|null $contactId
 * @property string|null $matterId
 * @property string|null $assignedToId
 * @property string $status
 * @property string $aiState
 * @property string|null $handoffReason
 * @property \Illuminate\Support\Carbon|null $handoffAt
 * @property int $unreadCount
 * @property \Illuminate\Support\Carbon|null $lastInboundAt
 * @property \Illuminate\Support\Carbon|null $lastMessageAt
 * @property string|null $lastPreview
 * @property string|null $lastDirection
 * @property array $tagIds
 * @property \Illuminate\Support\Carbon|null $blockedAt
 * @property \Illuminate\Support\Carbon|null $snoozedUntil
 * @property string|null $snoozedById
 * @property bool $priority
 * @property string|null $createdById
 * @property string|null $chatId
 * @property bool $isGroup
 * @property string|null $photoKey
 * @property \Illuminate\Support\Carbon|null $photoAt
 * @property \Illuminate\Support\Carbon $createdAt
 * @property \Illuminate\Support\Carbon $updatedAt
 */
class WhatsAppConversation extends Model
{
    protected $table = 'WhatsAppConversation';

    protected static ?string $idStrategy = 'cuid';

    protected static bool $tenantScoped = true;

    const CREATED_AT = 'createdAt';

    const UPDATED_AT = 'updatedAt';

    protected $casts = [
        'nameFromAgenda' => 'boolean',
        'handoffAt' => 'datetime',
        'unreadCount' => 'integer',
        'lastInboundAt' => 'datetime',
        'lastMessageAt' => 'datetime',
        'tagIds' => PgArray::class,
        'blockedAt' => 'datetime',
        'snoozedUntil' => 'datetime',
        'priority' => 'boolean',
        'isGroup' => 'boolean',
        'photoAt' => 'datetime',
        'createdAt' => 'datetime',
        'updatedAt' => 'datetime',
    ];

    public function connectionRel(): BelongsTo
    {
        return $this->belongsTo(WhatsAppConnection::class, 'connectionId', 'id');
    }

    public function contact(): BelongsTo
    {
        return $this->belongsTo(Contact::class, 'contactId', 'id');
    }

    public function matter(): BelongsTo
    {
        return $this->belongsTo(Matter::class, 'matterId', 'id');
    }

    public function messages(): HasMany
    {
        return $this->hasMany(WhatsAppMessage::class, 'conversationId', 'id');
    }

    public function states(): HasMany
    {
        return $this->hasMany(WhatsAppConversationState::class, 'conversationId', 'id');
    }

    public function events(): HasMany
    {
        return $this->hasMany(WhatsAppConversationEvent::class, 'conversationId', 'id');
    }

    public function group(): HasOne
    {
        return $this->hasOne(WhatsAppGroup::class, 'conversationId', 'id');
    }
}
