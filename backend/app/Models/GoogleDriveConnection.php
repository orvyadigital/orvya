<?php

namespace App\Models;

use App\Core\Database\Model;

/**
 * Tabela "GoogleDriveConnection". Gerado por scripts/tools/generate-models.mjs a partir de schema.prisma; não editar.
 *
 * @property string $id
 * @property string $tenantId
 * @property string $userId
 * @property string $email
 * @property string|null $name
 * @property string $status
 * @property string $refreshTokenEnc
 * @property string|null $accessTokenEnc
 * @property \Illuminate\Support\Carbon|null $accessTokenExpiresAt
 * @property \Illuminate\Support\Carbon $connectedAt
 * @property \Illuminate\Support\Carbon $createdAt
 * @property \Illuminate\Support\Carbon $updatedAt
 */
class GoogleDriveConnection extends Model
{
    protected $table = 'GoogleDriveConnection';

    protected static ?string $idStrategy = 'cuid';

    protected static bool $tenantScoped = true;

    const CREATED_AT = 'createdAt';

    const UPDATED_AT = 'updatedAt';

    protected $casts = [
        'accessTokenExpiresAt' => 'datetime',
        'connectedAt' => 'datetime',
        'createdAt' => 'datetime',
        'updatedAt' => 'datetime',
    ];
}
