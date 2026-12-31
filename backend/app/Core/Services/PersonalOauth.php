<?php

namespace App\Core\Services;

use App\Core\Context\Ctx;
use App\Core\Errors\AppError;
use App\Core\Errors\Errors;
use App\Core\Support\Crypto;
use App\Models\ChatgptConnection;
use App\Models\GoogleDriveConnection;
use App\Models\Membership;
use App\Models\Session;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Log;
use Symfony\Component\HttpFoundation\RedirectResponse;
use Throwable;

/**
 * Início e volta das conexões pessoais por OAuth 2.0 (Authorization Code com PKCE S256): a pessoa conecta a própria conta
 * de um serviço, numa janela, e só ela a usa. A tentativa vive 10 minutos no cache, sob o hash do `state`, com o
 * verificador cifrado, e serve uma vez só, na mesma sessão, com a mesma pessoa e no mesmo escritório que a começou.
 */
final class PersonalOauth
{
    private const TTL_S = 600;

    public function __construct(private RateLimitService $rate) {}

    /** Quem acessa como outra pessoa nunca usa a conta dela. */
    public static function ownAccount(): bool
    {
        return Ctx::get()->impersonatedBy === null;
    }

    private static function key(string $service, string $state): string
    {
        return "orvya:oauth-pessoal:$service:".Crypto::sha256($state);
    }

    /** @return array{state: string, nonce: string, challenge: string} */
    public function begin(string $service): array
    {
        $c = Ctx::get();
        if (! self::ownAccount()) {
            throw Errors::forbidden('Encerre o acesso como outra pessoa antes de conectar uma conta.');
        }
        $this->rate->hit("oauth-pessoal:$service:{$c->userId}", 30, 600);
        [$state, $nonce, $verifier] = [Crypto::token(32), Crypto::token(16), Crypto::token(48)];
        Cache::put(self::key($service, $state), [
            'tenantId' => Ctx::tenantId(), 'userId' => Ctx::userId(), 'sessionId' => (string) $c->sessionId, 'nonce' => $nonce, 'verifierEnc' => Crypto::encrypt($verifier),
        ], self::TTL_S);

        return ['state' => $state, 'nonce' => $nonce, 'challenge' => rtrim(strtr(base64_encode(hash('sha256', $verifier, true)), '+/', '-_'), '=')];
    }

    /**
     * A tentativa da volta, consumida; ou o código do motivo da recusa (`expirado`, `sessao` ou `sem-permissao`). A rota é
     * pública: a sessão vem do cookie e é conferida aqui, fora do "acessar como".
     *
     * @return array{tenantId: string, userId: string, nonce: string, verifier: string}|string
     */
    private function finish(string $service, mixed $state): array|string
    {
        if (! is_string($state) || $state === '' || strlen($state) > 255) {
            return 'expirado';
        }
        $key = self::key($service, $state);
        // Uso único: o primeiro retorno marca a tentativa; outro, ao mesmo tempo, não a encontra livre.
        if (! Cache::add("$key:usada", 1, self::TTL_S)) {
            return 'expirado';
        }
        $attempt = Cache::pull($key);
        if (! is_array($attempt)) {
            return 'expirado';
        }
        $c = Ctx::get();
        $session = $c->sessionId ? Session::admin()->where('id', $c->sessionId)->first(['id', 'kind', 'impersonatedBy', 'revokedAt']) : null;
        if (! $session || $session->kind !== 'APP' || $session->impersonatedBy || $session->revokedAt || $c->userId !== $attempt['userId'] || $c->sessionId !== $attempt['sessionId']) {
            return 'sessao';
        }
        if (! Membership::admin()->where('tenantId', $attempt['tenantId'])->where('userId', $attempt['userId'])->where('status', 'ACTIVE')->where('isCustomerPortal', false)->exists()) {
            return 'sem-permissao';
        }

        return ['tenantId' => $attempt['tenantId'], 'userId' => $attempt['userId'], 'nonce' => $attempt['nonce'], 'verifier' => Crypto::decrypt($attempt['verifierEnc'])];
    }

    /**
     * Volta da janela: confere a tentativa e deixa `$connect` trocar o código (o corpo do pedido vai pronto) e gravar a
     * conexão, dizendo o resultado. Devolve o caminho da página de resultado, sem código nem token no endereço.
     *
     * @param  array<string, mixed>  $q
     * @param  \Closure(array<string, string>, array<string, string>, array{tenantId: string, userId: string, nonce: string, verifier: string}): string  $connect
     */
    public function complete(string $service, array $q, PersonalAppSettings $app, \Closure $connect): string
    {
        $attempt = $this->finish($service, $q['state'] ?? null);
        $creds = $app->credentials();
        $result = match (true) {
            is_string($attempt) => $attempt,
            isset($q['error']) => $q['error'] === 'access_denied' ? 'cancelado' : 'falhou',
            $creds === null => 'indisponivel',
            ! is_string($q['code'] ?? null) => 'falhou',
            default => null,
        };
        if ($result === null) {
            try {
                $result = $connect($creds, ['grant_type' => 'authorization_code', 'code' => $q['code'], 'code_verifier' => $attempt['verifier'], 'redirect_uri' => $app::redirectUri()], $attempt);
            } catch (Throwable $e) {
                Log::warning("[Conexão pessoal: $service] Não concluída: ".($e instanceof AppError ? $e->errorCode : get_class($e)));
                $result = 'falhou';
            }
        }

        return "/app/conexao/$service?resultado=$result";
    }

    /** A volta da janela não guarda nada em cache e sai sem COOP, para a página ainda falar com quem a abriu. */
    public static function redirect(string $path): RedirectResponse
    {
        return new RedirectResponse(rtrim((string) config('orvya.app_url'), '/').$path, 302, [
            'Cache-Control' => 'no-store', 'Referrer-Policy' => 'no-referrer', 'Cross-Origin-Opener-Policy' => 'unsafe-none',
        ]);
    }

    /**
     * Os tokens da resposta como a conexão os guarda, cifrados. Sem um novo de renovação, o anterior continua.
     *
     * @param  array<string, mixed>  $t
     * @return array<string, mixed>
     */
    public static function tokens(array $t): array
    {
        return [
            'accessTokenEnc' => Crypto::encrypt((string) $t['access_token']), 'accessTokenExpiresAt' => Carbon::now()->addSeconds((int) ($t['expires_in'] ?? 3000)),
        ] + (is_string($t['refresh_token'] ?? null) ? ['refreshTokenEnc' => Crypto::encrypt($t['refresh_token'])] : []);
    }

    /** @return array{enabled: bool, connected: bool, status: ?string, email: ?string, name: ?string, connectedAt: ?string} */
    public static function status(bool $enabled, ChatgptConnection|GoogleDriveConnection|null $c): array
    {
        return [
            'enabled' => $enabled, 'connected' => $c?->status === 'ACTIVE', 'status' => $c?->status,
            'email' => $c?->email, 'name' => $c?->name, 'connectedAt' => $c?->connectedAt?->toIso8601String(),
        ];
    }
}
