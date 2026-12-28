<?php

namespace App\Modules\WhatsApp\Qr;

use App\Core\Http\Attributes\HttpCode;
use App\Core\Http\Attributes\RequireOffice;
use App\Core\Http\Attributes\RequirePlanFunction;
use App\Core\Http\Controller;
use App\Modules\WhatsApp\Schemas;
use App\Modules\WhatsApp\WhatsAppAccess;

/** Conectar um número por QR Code (Configurações › Integrações › WhatsApp), só para administradores. */
#[RequirePlanFunction('whatsapp')]
#[RequireOffice('admin.access')]
class QrController extends Controller
{
    public function __construct(private QrConnection $svc, private WhatsAppAccess $access) {}

    public function callAction($method, $parameters)
    {
        $this->access->assertAvailable();

        return parent::callAction($method, $parameters);
    }

    #[HttpCode(200)]
    public function start()
    {
        return $this->svc->start($this->body(Schemas::qrStart()));
    }

    public function poll(string $id)
    {
        return $this->svc->poll($id);
    }

    #[HttpCode(200)]
    public function code(string $id)
    {
        return $this->svc->code($id, $this->body(Schemas::qrCode())['phone']);
    }

    #[HttpCode(204)]
    public function cancel(string $id)
    {
        $this->svc->cancel($id);
    }
}
