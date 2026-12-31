<?php

namespace App\Modules\Superadmin;

use App\Core\Http\Attributes\RequirePlatform;
use App\Core\Http\Attributes\RequirePlatformAreas;
use App\Core\Http\PersonalAppAdminController;
use App\Core\Services\MicrosoftOidcService;

/** Super Admin › Integrações › Login com Microsoft. */
#[RequirePlatformAreas('PLATFORM')]
class MicrosoftLoginController extends PersonalAppAdminController
{
    public function __construct(MicrosoftOidcService $platform)
    {
        parent::__construct($platform);
    }

    #[RequirePlatform('platform.write')]
    public function save()
    {
        return $this->platform->save($this->body(Schemas::microsoftLoginSettings()));
    }
}
