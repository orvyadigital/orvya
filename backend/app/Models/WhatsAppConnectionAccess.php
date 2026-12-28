<?php

namespace App\Models;

use App\Core\Database\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * Tabela "WhatsAppConnectionAccess". Gerado por scripts/tools/generate-models.mjs a partir de schema.prisma; não editar.
 *
 * @property string $id
 * @property string $tenantId
 * @property string $connectionId
 * @property string|null $userId
 * @property string|null $teamId
 */
class WhatsAppConnectionAccess extends Model
{
    protected $table = 'WhatsAppConnectionAccess';

    protected static ?string $idStrategy = 'cuid';

    protected static bool $tenantScoped = true;

    public $timestamps = false;

    public function connectionRel(): BelongsTo
    {
        return $this->belongsTo(WhatsAppConnection::class, 'connectionId', 'id');
    }

    public function team(): BelongsTo
    {
        return $this->belongsTo(Team::class, 'teamId', 'id');
    }
}
