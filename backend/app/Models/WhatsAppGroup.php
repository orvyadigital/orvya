<?php

namespace App\Models;

use App\Core\Database\Casts\JsonValue;
use App\Core\Database\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * Tabela "WhatsAppGroup". Gerado por scripts/tools/generate-models.mjs a partir de schema.prisma; não editar.
 *
 * @property string $id
 * @property string $tenantId
 * @property string $conversationId
 * @property string|null $description
 * @property string|null $ownerId
 * @property \Illuminate\Support\Carbon|null $groupCreatedAt
 * @property bool $infoAdminsOnly
 * @property bool $messagesAdminsOnly
 * @property bool $membersCanAdd
 * @property bool $membersCanShareHistory
 * @property bool $approvalRequired
 * @property mixed $participants
 * @property int $size
 * @property string $myRole
 * @property \Illuminate\Support\Carbon|null $leftAt
 * @property \Illuminate\Support\Carbon|null $syncedAt
 * @property \Illuminate\Support\Carbon $createdAt
 * @property \Illuminate\Support\Carbon $updatedAt
 */
class WhatsAppGroup extends Model
{
    protected $table = 'WhatsAppGroup';

    protected static ?string $idStrategy = 'cuid';

    protected static bool $tenantScoped = true;

    const CREATED_AT = 'createdAt';

    const UPDATED_AT = 'updatedAt';

    protected $casts = [
        'groupCreatedAt' => 'datetime',
        'infoAdminsOnly' => 'boolean',
        'messagesAdminsOnly' => 'boolean',
        'membersCanAdd' => 'boolean',
        'membersCanShareHistory' => 'boolean',
        'approvalRequired' => 'boolean',
        'participants' => JsonValue::class,
        'size' => 'integer',
        'leftAt' => 'datetime',
        'syncedAt' => 'datetime',
        'createdAt' => 'datetime',
        'updatedAt' => 'datetime',
    ];

    public function conversation(): BelongsTo
    {
        return $this->belongsTo(WhatsAppConversation::class, 'conversationId', 'id');
    }
}
