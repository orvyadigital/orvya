<?php

namespace App\Modules\Captain\Chatgpt;

use App\Core\Services\PersonalAppSettings;
use App\Core\Support\Crypto;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Http;
use Throwable;

/**
 * Aplicativo do Orvya na OpenAI para "Entrar com o ChatGPT". A OpenAI só libera o uso do plano da pessoa em serviço
 * hospedado para aplicativos aprovados por ela: sem as credenciais (variáveis CHATGPT_* ou painel) e sem ligar em Super
 * Admin › Integrações › ChatGPT, nada disto aparece nos escritórios.
 */
class ChatgptPlatform extends PersonalAppSettings
{
    public const SETTING_KEY = 'chatgpt';

    /** Escopo que deixa a pergunta usar o plano da pessoa. */
    public const PLAN_SCOPE = 'chatgpt.tokens.use.direct';

    public const SCOPES = 'openid profile email offline_access resource.invoke '.self::PLAN_SCOPE;

    protected const NAME = 'ChatGPT';

    protected const CONFIG = 'chatgpt';

    protected const CALLBACK = '/api/v1/chatgpt/callback';

    protected const NOT_CONFIGURED = 'CHATGPT_NOT_CONFIGURED';

    /** @return array<string, mixed> */
    public function view(): array
    {
        return parent::view() + ['scopes' => explode(' ', self::SCOPES)];
    }

    /** @param array{clientId: string, clientSecret?: ?string} $input */
    public function save(array $input): array
    {
        [$cur, $typed] = $this->begin($input, ['clientSecret' => 'Informe o Client Secret.']);

        // Salvar não liga: o interruptor do painel é uma decisão à parte, depois da aprovação da OpenAI.
        return $this->store($cur, $typed, (bool) ($cur['enabled'] ?? false), $input, []);
    }

    /** Troca de um código inventado: `invalid_grant` prova que a OpenAI aceitou o cliente e o segredo. */
    protected function check(array $creds): array
    {
        try {
            $r = $this->tokenRequest($creds, ['grant_type' => 'authorization_code', 'code' => 'orvya-teste-de-credenciais', 'redirect_uri' => self::redirectUri(), 'code_verifier' => Crypto::token(48)]);
        } catch (Throwable) {
            return ['ok' => false, 'error' => 'Não foi possível falar com a OpenAI. Tente novamente em alguns minutos.'];
        }

        return match ((string) $r->json('error')) {
            'invalid_grant' => ['ok' => true],
            'invalid_client', 'unauthorized_client' => ['ok' => false, 'error' => 'Client ID ou Client Secret incorretos.'],
            default => ['ok' => false, 'error' => 'Resposta inesperada da OpenAI.'],
        };
    }

    /**
     * Pedido ao endereço de tokens, com o aplicativo identificado por HTTP Basic.
     *
     * @param  array<string, string>  $c
     * @param  array<string, string>  $body
     */
    public function tokenRequest(array $c, array $body): Response
    {
        return Http::asForm()->acceptJson()->timeout(15)->withOptions(['allow_redirects' => false])
            ->withBasicAuth(rawurlencode($c['clientId']), rawurlencode($c['clientSecret']))
            ->post((string) config('orvya.chatgpt.token_url'), ['client_id' => $c['clientId']] + $body);
    }
}
