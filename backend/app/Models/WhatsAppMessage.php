<?php

namespace App\Models;

use App\Core\Database\Casts\BigIntString;
use App\Core\Database\Casts\JsonValue;
use App\Core\Database\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * Tabela "WhatsAppMessage". Gerado por scripts/tools/generate-models.mjs a partir de schema.prisma; não editar.
 *
 * @property string $id
 * @property string $tenantId
 * @property string $conversationId
 * @property string $seq
 * @property string|null $wamid
 * @property string|null $clientId
 * @property string $direction
 * @property string $origin
 * @property string $type
 * @property string|null $body
 * @property mixed|null $payload
 * @property string|null $replyToWamid
 * @property mixed $reactions
 * @property string|null $mediaId
 * @property string|null $mediaStatus
 * @property string|null $mediaKey
 * @property string|null $mediaMime
 * @property string|null $mediaName
 * @property int|null $mediaSize
 * @property string|null $transcript
 * @property string|null $transcriptStatus
 * @property string $status
 * @property int|null $errorCode
 * @property string|null $errorText
 * @property bool $isHistory
 * @property string|null $authorId
 * @property string|null $authorName
 * @property string|null $authorPhone
 * @property mixed|null $receipts
 * @property string|null $sentById
 * @property \Illuminate\Support\Carbon $sentAt
 * @property \Illuminate\Support\Carbon|null $editedAt
 * @property \Illuminate\Support\Carbon|null $revokedAt
 * @property \Illuminate\Support\Carbon $createdAt
 * @property \Illuminate\Support\Carbon $updatedAt
 */
class WhatsAppMessage extends Model
{
    protected $table = 'WhatsAppMessage';

    protected static ?string $idStrategy = 'cuid';

    protected static bool $tenantScoped = true;

    const CREATED_AT = 'createdAt';

    const UPDATED_AT = 'updatedAt';

    protected $casts = [
        'seq' => BigIntString::class,
        'payload' => JsonValue::class,
        'reactions' => JsonValue::class,
        'mediaSize' => 'integer',
        'errorCode' => 'integer',
        'isHistory' => 'boolean',
        'receipts' => JsonValue::class,
        'sentAt' => 'datetime',
        'editedAt' => 'datetime',
        'revokedAt' => 'datetime',
        'createdAt' => 'datetime',
        'updatedAt' => 'datetime',
    ];

    public function conversation(): BelongsTo
    {
        return $this->belongsTo(WhatsAppConversation::class, 'conversationId', 'id');
    }
}
