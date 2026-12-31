<?php

namespace App\Modules\Drive;

use App\Core\Http\Attributes\RequirePlatform;
use App\Core\Http\Attributes\RequirePlatformAreas;
use App\Core\Http\PersonalAppAdminController;

/** Super Admin › Integrações › Dropbox. */
#[RequirePlatformAreas('PLATFORM')]
class DropboxAdminController extends PersonalAppAdminController
{
    public function __construct(DropboxPlatform $platform)
    {
        parent::__construct($platform);
    }

    #[RequirePlatform('platform.write')]
    public function save()
    {
        return $this->platform->save($this->body(Schemas::keyPair()));
    }
}
