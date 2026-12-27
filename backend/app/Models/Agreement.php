<?php

namespace App\Models;

use App\Core\Database\Casts\DecimalValue;
use App\Core\Database\Casts\JsonValue;
use App\Core\Database\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

/**
 * Tabela "Agreement". Gerado por scripts/tools/generate-models.mjs a partir de schema.prisma; não editar.
 *
 * @property string $id
 * @property string $tenantId
 * @property string $matterId
 * @property string $contactId
 * @property string $status
 * @property string $previewId
 * @property string $conversationId
 * @property string $previewMessageId
 * @property string $confirmMessageId
 * @property string $total
 * @property string $phone
 * @property string|null $authorizationId
 * @property string|null $documentId
 * @property string|null $envelopeId
 * @property \Illuminate\Support\Carbon|null $envelopeRequestedAt
 * @property \Illuminate\Support\Carbon|null $lastResentAt
 * @property string|null $signedDocumentId
 * @property \Illuminate\Support\Carbon|null $signedAt
 * @property string|null $activityId
 * @property \Illuminate\Support\Carbon|null $attachedAt
 * @property string|null $slipsDocumentId
 * @property \Illuminate\Support\Carbon|null $slipsAttachedAt
 * @property string|null $protocolActivityId
 * @property \Illuminate\Support\Carbon|null $protocolAttachedAt
 * @property \Illuminate\Support\Carbon|null $protocolSlipsAttachedAt
 * @property string|null $defaultActivityId
 * @property string|null $failedStep
 * @property int $failures
 * @property \Illuminate\Support\Carbon|null $retryAt
 * @property mixed $notes
 * @property \Illuminate\Support\Carbon $createdAt
 * @property \Illuminate\Support\Carbon $updatedAt
 */
class Agreement extends Model
{
    protected $table = 'Agreement';

    protected static ?string $idStrategy = 'cuid';

    protected static bool $tenantScoped = true;

    const CREATED_AT = 'createdAt';

    const UPDATED_AT = 'updatedAt';

    protected $casts = [
        'total' => DecimalValue::class,
        'envelopeRequestedAt' => 'datetime',
        'lastResentAt' => 'datetime',
        'signedAt' => 'datetime',
        'attachedAt' => 'datetime',
        'slipsAttachedAt' => 'datetime',
        'protocolAttachedAt' => 'datetime',
        'protocolSlipsAttachedAt' => 'datetime',
        'failures' => 'integer',
        'retryAt' => 'datetime',
        'notes' => JsonValue::class,
        'createdAt' => 'datetime',
        'updatedAt' => 'datetime',
    ];

    public function matter(): BelongsTo
    {
        return $this->belongsTo(Matter::class, 'matterId', 'id');
    }

    public function contact(): BelongsTo
    {
        return $this->belongsTo(Contact::class, 'contactId', 'id');
    }

    public function installments(): HasMany
    {
        return $this->hasMany(AgreementInstallment::class, 'agreementId', 'id');
    }
}
