<?php

namespace App\Models;

use App\Core\Database\Model;

/**
 * Tabela "OneDriveFolder". Gerado por scripts/tools/generate-models.mjs a partir de schema.prisma; não editar.
 *
 * @property string $id
 * @property string $tenantId
 * @property string|null $matterId
 * @property string|null $contactId
 * @property string|null $consultationId
 * @property string $folderId
 * @property string $name
 * @property string $url
 * @property string $createdById
 * @property \Illuminate\Support\Carbon $createdAt
 * @property \Illuminate\Support\Carbon $updatedAt
 */
class OneDriveFolder extends Model
{
    protected $table = 'OneDriveFolder';

    protected static ?string $idStrategy = 'cuid';

    protected static bool $tenantScoped = true;

    const CREATED_AT = 'createdAt';

    const UPDATED_AT = 'updatedAt';

    protected $casts = [
        'createdAt' => 'datetime',
        'updatedAt' => 'datetime',
    ];
}
