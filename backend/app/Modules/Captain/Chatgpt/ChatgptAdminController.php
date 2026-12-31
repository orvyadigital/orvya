<?php

namespace App\Modules\Captain\Chatgpt;

use App\Core\Http\Attributes\RequirePlatform;
use App\Core\Http\Attributes\RequirePlatformAreas;
use App\Core\Http\PersonalAppAdminController;
use App\Core\Validation\Z;

/** Super Admin › Integrações › ChatGPT. */
#[RequirePlatformAreas('PLATFORM')]
class ChatgptAdminController extends PersonalAppAdminController
{
    public function __construct(ChatgptPlatform $platform)
    {
        parent::__construct($platform);
    }

    #[RequirePlatform('platform.write')]
    public function save()
    {
        return $this->platform->save($this->body(Z::object([
            'clientId' => Z::string()->trim()->max(200)->regex('/^oaiapp_[\w-]+$/D', 'O Client ID começa com oaiapp_.'),
            'clientSecret' => Z::string()->trim()->max(300)->optional()->nullable(),
        ])));
    }
}
