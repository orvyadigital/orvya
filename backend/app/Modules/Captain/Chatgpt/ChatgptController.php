<?php

namespace App\Modules\Captain\Chatgpt;

use App\Core\Http\Attributes\HttpCode;
use App\Core\Http\Attributes\PublicRoute;
use App\Core\Http\Controller;
use App\Core\Validation\Z;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\RedirectResponse;

/** ChatGPT de cada pessoa: conectar, escolher o modelo e desconectar. */
class ChatgptController extends Controller
{
    public function __construct(private ChatgptConnections $connections) {}

    public function status()
    {
        return $this->connections->status();
    }

    #[HttpCode(200)]
    public function connect()
    {
        return $this->connections->start();
    }

    /** Volta da janela do ChatGPT. Pública: a sessão vem do cookie e é conferida contra a tentativa. */
    #[PublicRoute]
    public function callback(Request $request)
    {
        return new RedirectResponse(rtrim((string) config('orvya.app_url'), '/').$this->connections->callback($request->query->all()), 302, [
            'Cache-Control' => 'no-store', 'Referrer-Policy' => 'no-referrer', 'Cross-Origin-Opener-Policy' => 'unsafe-none',
        ]);
    }

    #[HttpCode(200)]
    public function disconnect()
    {
        return $this->connections->disconnect();
    }

    public function models()
    {
        return $this->connections->modelOptions();
    }

    public function setModel()
    {
        return $this->connections->setModel($this->body(Z::object(['model' => Z::string()->min(1)->max(120)]))['model']);
    }
}
