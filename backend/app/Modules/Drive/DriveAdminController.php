<?php

namespace App\Modules\Drive;

use App\Core\Http\Attributes\RequirePlatform;
use App\Core\Http\PersonalAppAdminController;

/** Super Admin › Integrações › Google Drive. */
class DriveAdminController extends PersonalAppAdminController
{
    public function __construct(DrivePlatform $platform)
    {
        parent::__construct($platform);
    }

    #[RequirePlatform('platform.write')]
    public function save()
    {
        return $this->platform->save($this->body(Schemas::platform()));
    }
}
