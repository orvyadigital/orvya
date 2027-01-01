<?php

namespace App\Modules\Captain\Chatgpt;

use App\Core\Services\PersonalAppSettings;
use App\Core\Support\Crypto;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Http;
use Throwable;

/**
 * Aplicativo do Orvya na OpenAI para "Entrar com o ChatGPT". A OpenAI só libera o uso do plano da pessoa em serviço
 * hospedado para aplicativos aprovados por ela: sem o Client ID (variável CHATGPT_CLIENT_ID ou painel), nada disto aparece
 * nos escritórios. O aplicativo é público (PKCE): não há segredo.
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

    /** Sem segredo: o aplicativo é público (PKCE), e o Client ID basta. */
    protected const SECRETS = [];

    /** @return array<string, string>|null null: sem Client ID, o ChatGPT não aparece nos escritórios */
    public function credentials(bool $evenOff = false): ?array
    {
        $s = $this->settings->get(self::SETTING_KEY);
        $id = self::fromEnv() ? (string) config('orvya.chatgpt.client_id') : (is_array($s) ? (string) ($s['clientId'] ?? '') : '');

        return $id === '' ? null : ['clientId' => $id];
    }

    /** @return array<string, mixed> */
    public function view(): array
    {
        $v = parent::view();

        return ['enabled' => $v['active']] + $v + ['scopes' => explode(' ', self::SCOPES)];
    }

    /** @param array{clientId: string} $input */
    public function save(array $input): array
    {
        [$cur] = $this->begin($input, []);

        return $this->store($cur, [], true, $input, []);
    }

    /** Troca de um código inventado: `invalid_grant` prova que a OpenAI aceitou o Client ID. */
    protected function check(array $creds): array
    {
        try {
            $r = $this->tokenRequest($creds, ['grant_type' => 'authorization_code', 'code' => 'orvya-teste-de-credenciais', 'redirect_uri' => self::redirectUri(), 'code_verifier' => Crypto::token(48)]);
        } catch (Throwable) {
            return ['ok' => false, 'error' => 'Não foi possível falar com a OpenAI. Tente novamente em alguns minutos.'];
        }

        return match (self::errorCode($r)) {
            'invalid_grant' => ['ok' => true],
            'invalid_client', 'unauthorized_client' => ['ok' => false, 'error' => 'Client ID incorreto.'],
            default => ['ok' => false, 'error' => 'Resposta inesperada da OpenAI.'],
        };
    }

    /**
     * Pedido ao endereço de tokens. O aplicativo é público: vai o Client ID no corpo, sem HTTP Basic.
     *
     * @param  array<string, string>  $c
     * @param  array<string, string>  $body
     */
    public function tokenRequest(array $c, array $body): Response
    {
        return Http::asForm()->acceptJson()->timeout(15)->withOptions(['allow_redirects' => false])
            ->post((string) config('orvya.chatgpt.token_url'), ['client_id' => $c['clientId']] + $body);
    }
}
