<?php

namespace App\Modules\Drive;

use App\Core\Http\Attributes\HttpCode;
use App\Core\Http\Attributes\RequirePlatform;
use App\Core\Http\Controller;

/** Super Admin › Integrações › Google Drive. */
class DriveAdminController extends Controller
{
    public function __construct(private DrivePlatform $platform) {}

    #[RequirePlatform('platform.read')]
    public function view()
    {
        return $this->platform->view();
    }

    #[RequirePlatform('platform.write')]
    public function save()
    {
        return $this->platform->save($this->body(Schemas::platform()));
    }

    #[RequirePlatform('platform.write')]
    public function enabled()
    {
        return $this->platform->setEnabled($this->body(Schemas::enabled())['enabled']);
    }

    #[RequirePlatform('platform.write')]
    public function remove()
    {
        return $this->platform->remove();
    }

    #[RequirePlatform('platform.read')]
    #[HttpCode(200)]
    public function test()
    {
        return $this->platform->test();
    }
}
