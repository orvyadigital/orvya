<?php

namespace App\Modules\Drive;

use App\Core\Http\Attributes\RequirePlatformAreas;
use App\Core\Http\PersonalAppAdminController;

/** Super Admin › Integrações › OneDrive. As credenciais são as do Login com Microsoft. */
#[RequirePlatformAreas('PLATFORM')]
class OneDriveAdminController extends PersonalAppAdminController
{
    public function __construct(OneDrivePlatform $platform)
    {
        parent::__construct($platform);
    }
}
