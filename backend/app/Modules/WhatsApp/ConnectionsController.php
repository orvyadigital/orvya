<?php

namespace App\Modules\WhatsApp;

use App\Core\Http\Attributes\HttpCode;
use App\Core\Http\Attributes\RequireOffice;
use App\Core\Http\Attributes\RequirePlanFunction;
use App\Core\Http\Controller;

/** Números de WhatsApp do escritório (Configurações › Integrações › WhatsApp), só para administradores. */
#[RequirePlanFunction('whatsapp')]
#[RequireOffice('admin.access')]
class ConnectionsController extends Controller
{
    public function __construct(private ConnectionService $svc, private WhatsAppAccess $access) {}

    public function callAction($method, $parameters)
    {
        $this->access->assertAvailable();

        return parent::callAction($method, $parameters);
    }

    public function overview()
    {
        return $this->svc->overview();
    }

    public function connect()
    {
        return $this->svc->connect($this->body(Schemas::connect()));
    }

    #[HttpCode(200)]
    public function register(string $id)
    {
        return $this->svc->register($id, $this->body(Schemas::pin())['pin']);
    }

    public function update(string $id)
    {
        return $this->svc->update($id, $this->body(Schemas::connection()));
    }

    public function disconnect(string $id)
    {
        return $this->svc->disconnect($id);
    }

    public function destroy(string $id)
    {
        return $this->svc->destroy($id);
    }
}
