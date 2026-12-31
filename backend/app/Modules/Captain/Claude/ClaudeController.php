<?php

namespace App\Modules\Captain\Claude;

use App\Core\Http\Attributes\HttpCode;
use App\Core\Http\Attributes\RequireOffice;
use App\Core\Http\Controller;
use App\Core\Validation\Z;

/** Assinatura do Claude do escritório: conectar pelo `claude setup-token` na janela do Claude, e desconectar. Só administradores. */
class ClaudeController extends Controller
{
    public function __construct(private ClaudeConnections $connections) {}

    #[RequireOffice('admin.access')]
    public function status()
    {
        return $this->connections->status();
    }

    #[RequireOffice('admin.access')]
    #[HttpCode(200)]
    public function start()
    {
        return $this->connections->start();
    }

    #[RequireOffice('admin.access')]
    #[HttpCode(200)]
    public function finish()
    {
        return $this->connections->finish($this->body(Z::object(['code' => Z::string()->trim()->max(600)->regex('/^[\w.~+\/=-]+#[\w.~+\/=-]+$/D', 'Copie o código inteiro, inclusive o # do meio.')]))['code']);
    }

    #[RequireOffice('admin.access')]
    #[HttpCode(204)]
    public function cancel(): void
    {
        $this->connections->cancel();
    }

    #[RequireOffice('admin.access')]
    #[HttpCode(200)]
    public function disconnect()
    {
        return $this->connections->disconnect();
    }
}
