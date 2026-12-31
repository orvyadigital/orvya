<?php

namespace App\Modules\Captain\Chatgpt;

use App\Core\Http\Attributes\HttpCode;
use App\Core\Http\Attributes\RequirePlatform;
use App\Core\Http\Controller;
use App\Core\Validation\Z;

/** Super Admin › Integrações › ChatGPT. */
class ChatgptAdminController extends Controller
{
    public function __construct(private ChatgptPlatform $platform) {}

    #[RequirePlatform('platform.read')]
    public function view()
    {
        return $this->platform->view();
    }

    #[RequirePlatform('platform.write')]
    public function save()
    {
        return $this->platform->save($this->body(Z::object([
            'clientId' => Z::string()->trim()->max(200)->regex('/^oaiapp_[\w-]+$/D', 'O Client ID começa com oaiapp_.'),
            'clientSecret' => Z::string()->trim()->max(300)->optional()->nullable(),
        ])));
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
