<?php

namespace App\Models;

use App\Core\Database\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * Tabela "WebPushSubscription". Gerado por scripts/tools/generate-models.mjs a partir de schema.prisma; não editar.
 *
 * @property string $id
 * @property string $userId
 * @property string $sessionId
 * @property string $endpoint
 * @property string $p256dh
 * @property string $auth
 * @property \Illuminate\Support\Carbon $createdAt
 * @property \Illuminate\Support\Carbon $lastSeenAt
 */
class WebPushSubscription extends Model
{
    protected $table = 'WebPushSubscription';

    protected static ?string $idStrategy = 'cuid';

    const CREATED_AT = 'createdAt';

    const UPDATED_AT = null;

    protected $casts = [
        'createdAt' => 'datetime',
        'lastSeenAt' => 'datetime',
    ];

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class, 'userId', 'id');
    }

    public function session(): BelongsTo
    {
        return $this->belongsTo(Session::class, 'sessionId', 'id');
    }
}
