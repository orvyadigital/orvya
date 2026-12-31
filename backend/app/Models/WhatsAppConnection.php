<?php

namespace App\Models;

use App\Core\Database\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;

/**
 * Tabela "WhatsAppConnection". Gerado por scripts/tools/generate-models.mjs a partir de schema.prisma; não editar.
 *
 * @property string $id
 * @property string $tenantId
 * @property string $name
 * @property string $mode
 * @property string $wabaId
 * @property string $phoneNumberId
 * @property string|null $businessId
 * @property string $displayPhone
 * @property string|null $verifiedName
 * @property string|null $qualityRating
 * @property string|null $tokenEnc
 * @property string|null $pinEnc
 * @property string $status
 * @property string|null $statusReason
 * @property bool $suspended
 * @property \Illuminate\Support\Carbon|null $paymentIssueAt
 * @property string $accessMode
 * @property string $aiMode
 * @property string|null $aiAssistantId
 * @property string $contactsSync
 * @property string $historySync
 * @property int $historyProgress
 * @property \Illuminate\Support\Carbon|null $syncDeadlineAt
 * @property \Illuminate\Support\Carbon|null $templatesSyncedAt
 * @property \Illuminate\Support\Carbon|null $remindersAt
 * @property \Illuminate\Support\Carbon|null $lastWebhookAt
 * @property string|null $restriction
 * @property \Illuminate\Support\Carbon|null $restrictedUntil
 * @property bool $groupsEnabled
 * @property string|null $connectedById
 * @property \Illuminate\Support\Carbon $connectedAt
 * @property \Illuminate\Support\Carbon|null $disconnectedAt
 * @property \Illuminate\Support\Carbon $createdAt
 * @property \Illuminate\Support\Carbon $updatedAt
 */
class WhatsAppConnection extends Model
{
    protected $table = 'WhatsAppConnection';

    protected static ?string $idStrategy = 'cuid';

    protected static bool $tenantScoped = true;

    const CREATED_AT = 'createdAt';

    const UPDATED_AT = 'updatedAt';

    protected $casts = [
        'suspended' => 'boolean',
        'paymentIssueAt' => 'datetime',
        'historyProgress' => 'integer',
        'syncDeadlineAt' => 'datetime',
        'templatesSyncedAt' => 'datetime',
        'remindersAt' => 'datetime',
        'lastWebhookAt' => 'datetime',
        'restrictedUntil' => 'datetime',
        'groupsEnabled' => 'boolean',
        'connectedAt' => 'datetime',
        'disconnectedAt' => 'datetime',
        'createdAt' => 'datetime',
        'updatedAt' => 'datetime',
    ];

    public function aiAssistant(): BelongsTo
    {
        return $this->belongsTo(CaptainAssistant::class, 'aiAssistantId', 'id');
    }

    public function access(): HasMany
    {
        return $this->hasMany(WhatsAppConnectionAccess::class, 'connectionId', 'id');
    }

    public function conversations(): HasMany
    {
        return $this->hasMany(WhatsAppConversation::class, 'connectionId', 'id');
    }

    public function templates(): HasMany
    {
        return $this->hasMany(WhatsAppTemplate::class, 'connectionId', 'id');
    }

    public function qrSession(): HasOne
    {
        return $this->hasOne(WhatsAppQrSession::class, 'connectionId', 'id');
    }
}
