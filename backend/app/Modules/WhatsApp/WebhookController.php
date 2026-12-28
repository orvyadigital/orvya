<?php

namespace App\Modules\WhatsApp;

use App\Core\Http\Attributes\HttpCode;
use App\Core\Http\Attributes\PublicRoute;
use App\Core\Http\Attributes\SkipCsrf;
use App\Core\Http\Controller;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/** Eventos do WhatsApp (sem sessão nem CSRF). Os da Meta são autenticados pelo `X-Hub-Signature-256`, com o segredo do aplicativo. */
#[PublicRoute]
#[SkipCsrf]
class WebhookController extends Controller
{
    public function __construct(private WebhookService $webhooks) {}

    /** Conferência do endereço. O PHP troca "." por "_" nos parâmetros (hub.mode chega como hub_mode), mas nem todo servidor. */
    public function verify(Request $request)
    {
        $hub = static fn (string $name): string => (string) ($request->query("hub_$name") ?? $request->query("hub.$name"));
        $challenge = $this->webhooks->challenge($hub('mode'), $hub('verify_token'), $hub('challenge'));

        return new Response($challenge, 200, ['Content-Type' => 'text/plain']);
    }

    #[HttpCode(200)]
    public function receive(Request $request)
    {
        return $this->webhooks->receive($request->getContent(), (string) $request->header('X-Hub-Signature-256', ''));
    }

    /** Números conectados por QR Code: cada sessão assina com o próprio segredo (HMAC SHA-512). */
    #[HttpCode(200)]
    public function receiveQr(Request $request)
    {
        return $this->webhooks->receiveQr($request->getContent(), (string) $request->header('X-Webhook-Hmac', ''));
    }
}
