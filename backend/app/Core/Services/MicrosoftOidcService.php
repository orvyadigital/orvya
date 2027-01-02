<?php

namespace App\Core\Services;

use App\Core\Errors\Errors;
use App\Core\Support\Crypto;
use App\Core\Support\Js;
use App\Models\User;
use App\Modules\Drive\OneDrivePlatform;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * Login com a Microsoft (OpenID Connect, Authorization Code com PKCE): o aplicativo do Orvya no Microsoft Entra, para contas
 * de empresas e pessoais. Fica nas variáveis MICROSOFT_* ou em Super Admin › Integrações › Login com Microsoft, e serve
 * também ao OneDrive dos escritórios.
 */
class MicrosoftOidcService extends PersonalAppSettings
{
    public const SETTING_KEY = 'auth.microsoft';

    /** Endereços da Microsoft para qualquer conta (`common`). Fixos: nunca vêm de configuração editável. */
    public const AUTH_URL = 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize';

    public const TOKEN_URL = 'https://login.microsoftonline.com/common/oauth2/v2.0/token';

    /** Diretório das contas pessoais (Outlook, Hotmail e as criadas com outro e-mail). */
    public const PERSONAL_TENANT = '9188040d-6c67-4c5b-b112-36a304b66dad';

    /** Somente autenticação: nada de e-mail, agenda ou arquivos. */
    private const SCOPES = ['openid', 'email', 'profile'];

    private const CLOCK_SKEW_S = 60;

    private const GUID = '/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/D';

    protected const NAME = 'Login com Microsoft';

    protected const CONFIG = 'microsoft';

    protected const CALLBACK = '/api/v1/auth/microsoft/callback';

    protected const NOT_CONFIGURED = 'MICROSOFT_NOT_CONFIGURED';

    /** Quem ligou a conta fica no próprio usuário: não há conexão a renovar. */
    protected function connections(): array
    {
        return ['active' => User::admin()->whereNotNull('microsoftSub')->count(), 'reconnect' => 0];
    }

    /** @return array<string, mixed> */
    public function view(): array
    {
        return parent::view() + ['scopes' => self::SCOPES];
    }

    /** @param array{enabled: bool, clientId: string, clientSecret?: ?string} $input */
    public function save(array $input): array
    {
        [$cur, $typed] = $this->begin($input, ['clientSecret' => 'Informe o Client Secret.']);
        $t = null;
        if (isset($typed['clientSecret']) && $input['enabled']) {
            $t = $this->check(['clientId' => $input['clientId'], 'clientSecret' => $typed['clientSecret']]);
            if (! $t['ok'] && in_array($t['code'] ?? null, ['MICROSOFT_INVALID_SECRET', 'MICROSOFT_UNKNOWN_CLIENT'], true)) {
                throw Errors::field($t['code'] === 'MICROSOFT_UNKNOWN_CLIENT' ? 'clientId' : 'clientSecret', (string) $t['error']);
            }
        }
        if (isset($typed['clientSecret'])) {
            // O OneDrive usa as mesmas credenciais: o teste dele era das anteriores.
            $this->settings->remove(OneDrivePlatform::SETTING_KEY.'.lastTest');
        }

        return $this->store($cur, $typed, $input['enabled'], $input, ['enabled' => $input['enabled']], $t);
    }

    /**
     * Troca de um código inventado, no formato das contas pessoais: com qualquer outro, a Microsoft recusa o código antes de
     * olhar o aplicativo. `invalid_grant` prova que ela aceitou o Client ID e o Client Secret.
     */
    public function check(array $creds, ?string $redirectUri = null): array
    {
        $redirectUri ??= self::redirectUri();
        try {
            $r = $this->tokenRequest($creds, ['grant_type' => 'authorization_code', 'code' => 'M.C500_BAY.2.U.00000000-0000-0000-0000-000000000000', 'code_verifier' => str_repeat('a', 43), 'redirect_uri' => $redirectUri]);
        } catch (Throwable) {
            return ['ok' => false, 'error' => 'Não foi possível falar com a Microsoft. Tente novamente em alguns minutos.', 'code' => 'MICROSOFT_NETWORK'];
        }
        $reasons = array_map(intval(...), (array) $r->json('error_codes'));

        return match (true) {
            in_array(7000222, $reasons, true) => ['ok' => false, 'error' => 'O Client Secret venceu. Crie outro no Microsoft Entra.', 'code' => 'MICROSOFT_INVALID_SECRET'],
            in_array(7000215, $reasons, true), self::errorCode($r) === 'invalid_client' => ['ok' => false, 'error' => 'Client Secret incorreto. Copie o valor do segredo, e não o ID dele.', 'code' => 'MICROSOFT_INVALID_SECRET'],
            in_array(700016, $reasons, true) => ['ok' => false, 'error' => 'Aplicativo não encontrado, ou sem as contas pessoais da Microsoft.', 'code' => 'MICROSOFT_UNKNOWN_CLIENT'],
            in_array(50011, $reasons, true) => ['ok' => false, 'error' => 'Endereço de retorno não autorizado no Microsoft Entra: '.$redirectUri, 'code' => 'MICROSOFT_REDIRECT_MISMATCH'],
            self::errorCode($r) === 'invalid_grant' => ['ok' => true],
            default => ['ok' => false, 'error' => 'Resposta inesperada da Microsoft.', 'code' => 'MICROSOFT_ERROR'],
        };
    }

    public function tokenRequest(array $c, array $body, string $url = self::TOKEN_URL): Response
    {
        return Http::asForm()->acceptJson()->timeout(10)->withOptions(['allow_redirects' => false])
            ->post($url, ['client_id' => $c['clientId'], 'client_secret' => $c['clientSecret']] + $body);
    }

    /**
     * @param  array<string, string>  $creds
     * @param  array{state: string, nonce: string, challenge: string, loginHint?: ?string}  $p
     */
    public function authorizationUrl(array $creds, array $p): string
    {
        return self::AUTH_URL.'?'.http_build_query([
            'client_id' => $creds['clientId'],
            'redirect_uri' => self::redirectUri(),
            'response_type' => 'code',
            'response_mode' => 'query',
            'scope' => implode(' ', self::SCOPES),
            'state' => $p['state'],
            'nonce' => $p['nonce'],
            'code_challenge' => $p['challenge'],
            'code_challenge_method' => 'S256',
            'prompt' => 'select_account',
        ] + (empty($p['loginHint']) ? [] : ['login_hint' => $p['loginHint']]));
    }

    /**
     * Troca o código da volta pela identidade da pessoa.
     *
     * @param  array<string, string>  $creds
     * @return array{sub: string, email: string, emailVerified: bool, name: string}
     */
    public function identify(array $creds, string $code, string $verifier, string $nonce): array
    {
        try {
            $r = $this->tokenRequest($creds, ['grant_type' => 'authorization_code', 'code' => $code, 'code_verifier' => $verifier, 'redirect_uri' => self::redirectUri(), 'scope' => implode(' ', self::SCOPES)]);
        } catch (Throwable $e) {
            Log::warning('Troca do código com a Microsoft falhou: '.get_class($e));
            throw new MicrosoftFlowError('falhou');
        }
        $idToken = $r->json('id_token');
        if (! $r->successful() || ! is_string($idToken)) {
            // Só os códigos de erro da Microsoft: nunca o corpo (pode conter tokens).
            Log::warning('Microsoft recusou a troca do código: '.(self::errorCode($r) ?: 'sem id_token').' '.implode(',', array_map(intval(...), (array) $r->json('error_codes'))));
            throw new MicrosoftFlowError('falhou');
        }

        return self::identity($idToken, $creds['clientId'], $nonce);
    }

    /**
     * Confere o ID token, recebido direto da Microsoft por HTTPS: a origem fica provada pelo TLS (OpenID Connect Core
     * §3.1.3.7, item 6), sem conferir a assinatura. Um token que chegue pelo navegador ou por um app não pode entrar aqui.
     *
     * A pessoa é `tid.oid`, nunca o e-mail: numa conta de empresa, o administrador escreve ali o endereço que quiser. O
     * e-mail só vale como confirmado nas contas pessoais, que a Microsoft confere, e nas de empresa dona do domínio
     * (`xms_edov`, declaração opcional ligada no aplicativo).
     *
     * @return array{sub: string, email: string, emailVerified: bool, name: string}
     */
    private static function identity(string $idToken, string $clientId, string $nonce): array
    {
        $p = json_decode((string) base64_decode(strtr(explode('.', $idToken)[1] ?? '', '-_', '+/')), true);
        $text = static fn (string $claim): string => is_array($p) && is_string($p[$claim] ?? null) ? Js::trim($p[$claim]) : '';
        [$tid, $oid] = [strtolower($text('tid')), strtolower($text('oid'))];
        $now = time();
        if (! preg_match(self::GUID, $tid) || ! preg_match(self::GUID, $oid)
            || $text('iss') !== "https://login.microsoftonline.com/$tid/v2.0" || $text('aud') !== $clientId
            || (int) ($p['exp'] ?? 0) + self::CLOCK_SKEW_S < $now || (int) ($p['nbf'] ?? 0) - self::CLOCK_SKEW_S > $now
            || $text('nonce') === '' || ! Crypto::safeEqual($text('nonce'), $nonce)) {
            throw new MicrosoftFlowError('falhou');
        }
        $email = self::email($text('email'));
        $verified = $email !== '' && ($tid === self::PERSONAL_TENANT || in_array($p['xms_edov'] ?? null, [true, 1, '1', 'true'], true));
        // Sem o e-mail, o nome de acesso só serve para a pessoa reconhecer a conta em Meu perfil.
        $email = $email ?: self::email($text('preferred_username'));
        $name = $text('name') ?: explode('@', $email)[0];

        return ['sub' => "$tid.$oid", 'email' => $email, 'emailVerified' => $verified, 'name' => mb_substr($name, 0, 120)];
    }

    private static function email(string $value): string
    {
        $email = mb_strtolower($value, 'UTF-8');

        return strlen($email) <= 254 && filter_var($email, FILTER_VALIDATE_EMAIL) ? $email : '';
    }
}
