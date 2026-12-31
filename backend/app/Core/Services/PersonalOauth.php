<?php

namespace App\Core\Services;

use App\Core\Context\Ctx;
use App\Core\Errors\Errors;
use App\Core\Support\Crypto;
use App\Models\Membership;
use App\Models\Session;
use Illuminate\Support\Facades\Cache;

/**
 * Início e volta das conexões pessoais por OAuth 2.0 (Authorization Code com PKCE S256): a pessoa conecta a própria conta
 * de um serviço, numa janela, e só ela a usa. A tentativa vive 10 minutos no cache, sob o hash do `state`, com o
 * verificador cifrado, e serve uma vez só, na mesma sessão, com a mesma pessoa e no mesmo escritório que a começou.
 */
final class PersonalOauth
{
    private const TTL_S = 600;

    public function __construct(private RateLimitService $rate) {}

    private static function key(string $service, string $state): string
    {
        return "orvya:oauth-pessoal:$service:".Crypto::sha256($state);
    }

    /** @return array{state: string, nonce: string, challenge: string} */
    public function begin(string $service): array
    {
        $c = Ctx::get();
        if ($c->impersonatedBy) {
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
    public function finish(string $service, mixed $state): array|string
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
}
