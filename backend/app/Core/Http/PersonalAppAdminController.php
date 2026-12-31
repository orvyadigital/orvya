<?php

namespace App\Core\Http;

use App\Core\Http\Attributes\HttpCode;
use App\Core\Http\Attributes\RequirePlatform;
use App\Core\Services\PersonalAppSettings;
use App\Core\Validation\Z;

/** Super Admin › Integrações: o painel de um serviço em que cada pessoa conecta a própria conta. Cada um tem o seu `save` e declara a área (`RequirePlatformAreas`), que não vem da classe-mãe. */
abstract class PersonalAppAdminController extends Controller
{
    public function __construct(protected PersonalAppSettings $platform) {}

    #[RequirePlatform('platform.read')]
    public function view()
    {
        return $this->platform->view();
    }

    #[RequirePlatform('platform.write')]
    public function enabled()
    {
        return $this->platform->setEnabled($this->body(Z::object(['enabled' => Z::boolean()]))['enabled']);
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
