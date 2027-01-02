<?php

namespace App\Modules\WhatsApp;

use App\Core\Http\Attributes\HttpCode;
use App\Core\Http\Attributes\RequireOffice;
use App\Core\Http\Attributes\RequirePlanFunction;
use App\Core\Http\Controller;
use App\Modules\WhatsApp\Qr\GroupsService;
use Symfony\Component\HttpKernel\Exception\HttpException;

/** Grupos do WhatsApp, nos números por QR Code. Quem vê cada número é conferido no serviço ({@see WhatsAppAccess}). */
#[RequirePlanFunction('whatsapp')]
class GroupsController extends Controller
{
    public function __construct(private GroupsService $svc, private ConversationsService $conversations, private WhatsAppAccess $access) {}

    public function callAction($method, $parameters)
    {
        $this->access->assertAvailable();

        return parent::callAction($method, $parameters);
    }

    public function get(string $id)
    {
        return $this->svc->get($id, request()->query('refresh') === '1');
    }

    #[RequireOffice('records.create')]
    #[HttpCode(200)]
    public function create()
    {
        return $this->conversations->get($this->svc->create($this->body(Schemas::newGroup()), request()->header('idempotency-key')));
    }

    #[RequireOffice('records.create')]
    public function update(string $id)
    {
        return $this->svc->update($id, $this->body(Schemas::group()));
    }

    #[RequireOffice('records.create')]
    #[HttpCode(200)]
    public function photo(string $id)
    {
        $file = $this->uploaded('file', 10 * 1024 * 1024) ?? throw new HttpException(400, 'Envie uma foto.');

        return $this->svc->photo($id, $file->buffer);
    }

    #[RequireOffice('records.create')]
    public function removePhoto(string $id)
    {
        return $this->svc->photo($id, null);
    }

    #[RequireOffice('records.create')]
    #[HttpCode(200)]
    public function add(string $id)
    {
        return $this->svc->add($id, $this->body(Schemas::groupPeople())['phones']);
    }

    #[RequireOffice('records.create')]
    #[HttpCode(200)]
    public function person(string $id)
    {
        $b = $this->body(Schemas::groupPerson());

        return $this->svc->person($id, $b['id'], $b['action']);
    }

    #[RequireOffice('records.create')]
    public function requests(string $id)
    {
        return ['items' => $this->svc->requests($id)];
    }

    #[RequireOffice('records.create')]
    #[HttpCode(200)]
    public function answer(string $id)
    {
        $b = $this->body(Schemas::groupRequest());

        return ['items' => $this->svc->answer($id, $b['id'], $b['approve'])];
    }

    #[RequireOffice('records.create')]
    public function link(string $id)
    {
        return ['link' => $this->svc->link($id, false)];
    }

    #[RequireOffice('records.create')]
    #[HttpCode(200)]
    public function renewLink(string $id)
    {
        return ['link' => $this->svc->link($id, true)];
    }

    /** O número sai para todo o escritório: só administradores e coordenadores, como apagar a conversa. */
    #[RequireOffice('records.editOthers')]
    #[HttpCode(200)]
    public function leave(string $id)
    {
        return $this->svc->leave($id);
    }

    public function receipts(string $id)
    {
        return $this->svc->receipts($id);
    }
}
