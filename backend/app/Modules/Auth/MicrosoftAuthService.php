<?php

namespace App\Modules\Auth;

use App\Core\Context\Ctx;
use App\Core\Database\Db;
use App\Core\Errors\AppError;
use App\Core\Errors\Errors;
use App\Core\Services\AuditService;
use App\Core\Services\MicrosoftFlowError;
use App\Core\Services\MicrosoftOidcService;
use App\Core\Services\RateLimitService;
use App\Core\Services\SettingsService;
use App\Core\Shared\Origin;
use App\Core\Support\Crypto;
use App\Core\Support\Js;
use App\Models\Session;
use App\Models\User;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * Entrar, cadastrar o escritório, aceitar convite e ligar a conta com a Microsoft, com as regras do Google: entra só a conta
 * já ligada, e um e-mail já cadastrado nunca é ligado sozinho. O cadastro e o convite pedem um e-mail que a Microsoft
 * confirme ({@see MicrosoftOidcService}); quem entra ou liga a conta com a senha não depende dele.
 *
 * @phpstan-type Identity array{sub: string, email: string, emailVerified: bool, name: string}
 */
class MicrosoftAuthService
{
    use ProviderFlow;

    /** Código do erro na volta para a tela de origem. */
    private const ERROR_PARAM = 'erroMicrosoft';

    public const OAUTH_COOKIE = 'orvya_ms_oauth';

    public const SIGNUP_COOKIE = 'orvya_ms_signup';

    private const COOKIE_PATH = '/api/v1/auth/microsoft';

    private const OAUTH_MAX_AGE_MS = 10 * 60 * 1000;

    private const SIGNUP_MAX_AGE_MS = 30 * 60 * 1000;

    /** Origem do cadastro guardada no servidor enquanto a pessoa está na Microsoft. */
    private const ORIGIN_PREFIX = 'microsoft:origin:';

    private const ORIGIN_TTL = 1800;

    /** Erros da API que viram códigos do retorno. */
    private const ERROR_CODES = [
        'NO_ACTIVE_MEMBERSHIP' => 'sem-acesso',
        'TOKEN_INVALID' => 'convite-invalido',
        'SIGNUP_DISABLED' => 'cadastro-desativado',
        'RATE_LIMITED' => 'limite',
        'MAINTENANCE' => 'manutencao',
    ];

    public function __construct(
        private MicrosoftOidcService $microsoft,
        private AuthService $auth,
        private SettingsService $settings,
        private RateLimitService $rate,
        private AuditService $audit,
    ) {}

    /** Início dos fluxos públicos (LOGIN, SIGNUP, INVITE): devolve o endereço para onde redirecionar. */
    public function start(Request $req, array $q): string
    {
        $st = ['purpose' => $q['purpose'], 'next' => self::safeNextPath($q['next'] ?? null), 'invite' => $q['invite'] ?? null];
        try {
            $this->rate->hit('microsoft:start:ip:'.$req->ip(), 60, 300);
            $creds = $this->microsoft->credentials();
            if (! $creds) {
                throw new MicrosoftFlowError('indisponivel');
            }
            $loginHint = null;
            if ($q['purpose'] === 'SIGNUP' && ! $this->signupOpen()) {
                throw new MicrosoftFlowError('cadastro-desativado');
            }
            if ($q['purpose'] === 'INVITE') {
                if (! Js::truthy($q['invite'] ?? null)) {
                    throw new MicrosoftFlowError('convite-invalido');
                }
                $loginHint = $this->auth->usableInvite($q['invite'])->user->email;
            }

            return $this->redirectToMicrosoft($creds, $st + ['remember' => in_array($q['remember'] ?? null, ['1', 'true'], true)] + $this->keepOrigin($req, $q['purpose']), $loginHint);
        } catch (Throwable $e) {
            return $this->appUrl(self::errorPath($st, $this->codeOf($e)));
        }
    }

    /** Meu perfil › Identificação: conectar a conta Microsoft exige a senha atual (confirmação de identidade). */
    public function startLink(string $password): array
    {
        $c = Ctx::get();
        if ($c->impersonatedBy) {
            throw Errors::forbidden('Encerre a impersonação antes de conectar uma conta Microsoft.');
        }
        $this->rate->hit("microsoft:link:{$c->userId}", 10, 900);
        $creds = $this->microsoft->credentials();
        if (! $creds) {
            throw Errors::rule('MICROSOFT_DISABLED', 'O Login com Microsoft não está habilitado.');
        }
        $user = $this->confirmPassword($password, 'conectar');

        return ['url' => $this->redirectToMicrosoft($creds, ['purpose' => 'LINK', 'userId' => $user->id, 'sessionId' => $c->sessionId], $user->email)];
    }

    /** `GET /auth/microsoft/callback`: valida estado e tokens e executa a regra do fluxo. Devolve o destino. */
    public function callback(Request $req, array $q): string
    {
        $st = $this->open($req->cookies->get(self::OAUTH_COOKIE), self::OAUTH_MAX_AGE_MS);
        // Uso único: o estado é descartado em qualquer resultado.
        $this->clearCookie(self::OAUTH_COOKIE);
        if (! $st) {
            return $this->appUrl(self::errorPath(null, 'sessao-expirada'));
        }
        try {
            if (! is_string($q['state'] ?? null) || ! Crypto::safeEqual($q['state'], (string) ($st['state'] ?? ''))) {
                throw new MicrosoftFlowError('falhou');
            }
            if (array_key_exists('error', $q)) {
                throw new MicrosoftFlowError($q['error'] === 'access_denied' ? 'cancelado' : 'falhou');
            }
            // O código das contas de empresa passa de 1.000 caracteres.
            if (! is_string($q['code'] ?? null) || $q['code'] === '' || Js::length($q['code']) > 8192) {
                throw new MicrosoftFlowError('falhou');
            }
            $creds = $this->microsoft->credentials();
            if (! $creds) {
                throw new MicrosoftFlowError('indisponivel');
            }
            $identity = $this->microsoft->identify($creds, $q['code'], $st['verifier'], $st['nonce']);

            return $this->appUrl(match ($st['purpose'] ?? null) {
                'LOGIN', 'SIGNUP' => $this->login($req, $st, $identity),
                'INVITE' => $this->acceptInvite($req, $st, $identity),
                'LINK' => $this->link($st, $identity),
                default => throw new MicrosoftFlowError('falhou'),
            });
        } catch (Throwable $e) {
            $code = $this->codeOf($e);
            if ($code === 'falhou' && ! $e instanceof MicrosoftFlowError) {
                Log::error('Retorno da Microsoft falhou: '.$e->getMessage());
            }

            return $this->appUrl(self::errorPath($st, $code));
        }
    }

    public function unlink(string $password): void
    {
        $c = Ctx::get();
        if ($c->impersonatedBy) {
            throw Errors::forbidden('Encerre a impersonação antes de desconectar a conta Microsoft.');
        }
        if (! User::admin()->where('id', $c->userId)->whereNotNull('microsoftSub')->exists()) {
            return;
        }
        $user = $this->confirmPassword($password, 'desconectar');
        $previousEmail = Db::adminTx(function () use ($user, $c) {
            $current = $this->auth->lockIdentity($user->id);
            $session = $this->auth->lockSession($user->id, $c->sessionId);
            if (! $session || $session->kind !== 'APP' || $session->impersonatedBy || $current->passwordHash !== $user->passwordHash) {
                throw Errors::unauthenticated();
            }
            if ($current->microsoftSub !== $user->microsoftSub) {
                throw Errors::conflict('MICROSOFT_LINK_CHANGED', 'Sua conta Microsoft foi alterada. Recarregue a página antes de desconectar.');
            }
            User::admin()->where('id', $user->id)->update(['microsoftSub' => null, 'microsoftEmail' => null, 'microsoftLinkedAt' => null]);
            // Como no vínculo: sessões abertas pela Microsoft não sobrevivem à desconexão.
            Session::admin()->where('userId', $user->id)->whereNull('revokedAt')->where('id', '!=', $session->id)->update(['revokedAt' => Carbon::now()]);

            return $current->microsoftEmail;
        });
        $this->audit->log(['action' => 'auth.microsoft.unlink', 'entity' => 'User', 'entityId' => $user->id, 'tenantId' => null, 'before' => ['microsoftEmail' => $previousEmail]]);
    }

    /** @return array{email: string, name: string} */
    public function signupInfo(Request $req): array
    {
        $this->rate->hit('microsoft:signup:info:ip:'.$req->ip(), 60, 300);
        $p = $this->pendingSignup($req);

        return ['email' => $p['email'], 'name' => $p['name']];
    }

    /**
     * Conclui o cadastro com a identidade e o e-mail já confirmados pela Microsoft, sem senha nem código.
     *
     * @return array<string, mixed>
     */
    public function signup(Request $req, array $input): array
    {
        $this->auth->assertSignupOpen($req);
        $p = $this->pendingSignup($req);
        $taken = User::admin()->where('email', $p['email'])->orWhere('microsoftSub', $p['sub'])->first();
        if ($taken && ! $this->auth->isUnclaimedInvitee($taken)) {
            throw Errors::conflict('MICROSOFT_ACCOUNT_EXISTS', 'Já existe uma conta Orvya para este e-mail. Entre com sua senha e conecte a Microsoft em Meu perfil.');
        }
        $officeName = Js::trim((string) ($input['officeName'] ?? ''));
        $sources = $input['attribution']['sources'] ?? [];
        $r = $this->auth->completeProviderOfficeSignup($req, [
            'officeName' => $officeName !== '' ? $officeName : mb_substr('Escritório de '.$input['name'], 0, 120),
            'user' => [
                'email' => $p['email'],
                'name' => $input['name'],
                'phone' => $input['phone'] ?? null,
                // Senha aleatória e descartada: o acesso é pela Microsoft até a pessoa definir uma.
                'passwordHash' => AuthService::hashPassword(Crypto::token(32)),
                'signupSources' => $sources,
                'signupSourceOther' => in_array('OTHER', $sources, true) ? ($input['attribution']['other'] ?? null) : null,
                'signupProcessVolume' => $input['processVolume'] ?? null,
                'microsoftSub' => $p['sub'],
                'microsoftEmail' => $p['email'],
                'microsoftLinkedAt' => Carbon::now(),
            ],
            // Origem guardada no servidor antes de sair para a Microsoft; sem ela, a que a tela enviou.
            'origin' => $this->takeOrigin($p['originRef'] ?? null) ?: Origin::sanitize(is_array($input['origin'] ?? null) ? $input['origin'] : null),
        ], 'MICROSOFT');
        $this->clearCookie(self::SIGNUP_COOKIE);

        return $r;
    }

    private function signupOpen(): bool
    {
        return Js::truthy($this->settings->get('signup.enabled', false));
    }

    /** @param array<string, mixed> $extra */
    private function redirectToMicrosoft(array $creds, array $extra, ?string $loginHint = null): string
    {
        ['verifier' => $verifier, 'challenge' => $challenge] = Crypto::pkce();
        $st = ['v' => 1] + $extra + ['state' => Crypto::token(24), 'nonce' => Crypto::token(24), 'verifier' => $verifier, 'iat' => Js::now()];
        $this->setCookie(self::OAUTH_COOKIE, $this->seal($st), self::OAUTH_MAX_AGE_MS);

        return $this->microsoft->authorizationUrl($creds, ['state' => $st['state'], 'nonce' => $st['nonce'], 'challenge' => $challenge, 'loginHint' => $loginHint]);
    }

    /** A senha atual da pessoa da sessão, com o limite da troca de senha e dos outros vínculos. */
    private function confirmPassword(string $password, string $verb): User
    {
        $userId = Ctx::get()->userId;
        $this->auth->limitPasswordCheck($userId);
        $user = User::admin()->findOrFail($userId);
        if (! AuthService::verifyPassword($user->passwordHash, $password)) {
            throw Errors::field('password', AuthService::hasOwnPassword($user) ? 'Senha incorreta.' : "Sua conta ainda não tem senha. Defina uma em \"Esqueceu a senha?\" antes de $verb a Microsoft.");
        }

        return $user;
    }

    private function codeOf(Throwable $e): string
    {
        return match (true) {
            $e instanceof MicrosoftFlowError => $e->flowCode,
            $e instanceof AppError => self::ERROR_CODES[$e->errorCode] ?? ($e->status === 429 ? 'limite' : 'falhou'),
            $e instanceof UniqueConstraintViolationException => 'conta-ligada',
            default => 'falhou',
        };
    }

    /**
     * LOGIN/SIGNUP: entra a conta já ligada. Sem ela, o cadastro de escritório, se estiver aberto, só com o e-mail
     * confirmado pela Microsoft.
     *
     * @param  Identity  $identity
     */
    private function login(Request $req, array $st, array $identity): string
    {
        $user = User::admin()->where('microsoftSub', $identity['sub'])->first();
        if (! $user) {
            if (! $identity['emailVerified']) {
                throw new MicrosoftFlowError('email-nao-verificado');
            }
            $sameEmail = User::admin()->where('email', $identity['email'])->first();
            if ($sameEmail && ! $this->auth->isUnclaimedInvitee($sameEmail)) {
                throw new MicrosoftFlowError('vinculo-necessario');
            }
            if (! $this->signupOpen()) {
                throw new MicrosoftFlowError('sem-conta');
            }
            $pending = ['v' => 1, 'iat' => Js::now()] + $identity + (is_string($st['originRef'] ?? null) ? ['originRef' => $st['originRef']] : []);
            $this->setCookie(self::SIGNUP_COOKIE, $this->seal($pending), self::SIGNUP_MAX_AGE_MS);

            return ($st['purpose'] ?? null) === 'LOGIN' ? '/signup?microsoft=1&aviso=sem-conta' : '/signup?microsoft=1';
        }
        if (! $user->isActive) {
            throw new MicrosoftFlowError('desativado');
        }
        if ($identity['email'] !== '' && $user->microsoftEmail !== $identity['email']) {
            $user->update(['microsoftEmail' => $identity['email']]);
        }
        $r = $this->auth->startSession($req, $user, ! empty($st['remember']), 'MICROSOFT');

        return ($r['redirectTo'] === '/portal' ? null : self::safeNextPath($st['next'] ?? null)) ?? $r['redirectTo'];
    }

    /**
     * INVITE: o e-mail confirmado pela Microsoft precisa ser o do convite. Ativa o vínculo pelo roteiro do aceite com senha
     * e liga a conta Microsoft à pessoa convidada.
     *
     * @param  Identity  $identity
     */
    private function acceptInvite(Request $req, array $st, array $identity): string
    {
        $m = $this->auth->usableInvite($st['invite'] ?? '');
        // Conta já ligada: a pessoa é a mesma, com ou sem e-mail confirmado.
        $linked = $m->user->microsoftSub === $identity['sub'];
        if (! $linked && ! $identity['emailVerified']) {
            throw new MicrosoftFlowError('email-nao-verificado');
        }
        $matches = static fn (string $email): bool => $linked || mb_strtolower($email, 'UTF-8') === $identity['email'];
        if (! $matches($m->user->email)) {
            throw new MicrosoftFlowError('convite-email');
        }
        if ($m->user->microsoftSub && ! $linked) {
            throw new MicrosoftFlowError('conta-ligada');
        }
        $this->assertFree($identity['sub'], $m->userId);
        $data = ['microsoftSub' => $identity['sub'], 'microsoftEmail' => $identity['email'] ?: $m->user->microsoftEmail, 'microsoftLinkedAt' => $m->user->microsoftLinkedAt ?? Carbon::now()];
        if (! $m->user->passwordChangedAt && AuthService::hasOwnPassword($m->user)) {
            $data['passwordChangedAt'] = Carbon::now();
        }
        $r = $this->auth->activateInvite($req, $m, $data, static function () use ($m, $matches) {
            // O e-mail do convidado pode ter mudado entre o início e o retorno.
            $fresh = User::admin()->findOrFail($m->userId, ['email', 'isActive']);
            if (! $fresh->isActive || ! $matches($fresh->email)) {
                throw new MicrosoftFlowError('convite-email');
            }
        });
        $this->audit->log(['action' => 'auth.microsoft.link', 'entity' => 'User', 'entityId' => $m->userId, 'after' => ['microsoftEmail' => $identity['email'], 'via' => 'invite']]);

        return $r['redirectTo'];
    }

    /**
     * LINK: conecta a conta Microsoft à pessoa da sessão que iniciou o fluxo (o e-mail pode ser outro). Uma conta Microsoft
     * só pode estar ligada a uma pessoa. Encerra as demais sessões.
     *
     * @param  Identity  $identity
     */
    private function link(array $st, array $identity): string
    {
        $c = Ctx::get();
        if (! Js::truthy($st['userId'] ?? null) || ! Js::truthy($st['sessionId'] ?? null) || $c->userId !== $st['userId'] || $c->sessionId !== $st['sessionId']) {
            throw new MicrosoftFlowError('sessao-expirada');
        }
        Db::adminTx(function () use ($st, $identity) {
            $user = $this->auth->lockIdentity($st['userId']);
            $session = $this->auth->lockSession($user->id, $st['sessionId']);
            $now = Carbon::now();
            if (! $session || $session->kind !== 'APP' || $session->impersonatedBy) {
                throw new MicrosoftFlowError('sessao-expirada');
            }
            $this->assertFree($identity['sub'], $user->id);
            User::admin()->where('id', $user->id)->update(['microsoftSub' => $identity['sub'], 'microsoftEmail' => $identity['email'] ?: null, 'microsoftLinkedAt' => $now, 'passwordChangedAt' => $user->passwordChangedAt ?? $now]);
            Session::admin()->where('userId', $user->id)->whereNull('revokedAt')->where('id', '!=', $session->id)->update(['revokedAt' => $now]);
        });
        $this->audit->log(['action' => 'auth.microsoft.link', 'entity' => 'User', 'entityId' => $st['userId'], 'tenantId' => null, 'after' => ['microsoftEmail' => $identity['email']]]);

        return '/app/profile/security?microsoft=conectada';
    }

    /** Uma conta Microsoft só pode estar ligada a uma pessoa. */
    private function assertFree(string $sub, string $userId): void
    {
        if (User::admin()->where('microsoftSub', $sub)->where('id', '!=', $userId)->exists()) {
            throw new MicrosoftFlowError('conta-ligada');
        }
    }

    /** @return array<string, mixed> a identidade guardada em cookie entre a Microsoft e a última etapa */
    private function pendingSignup(Request $req): array
    {
        return $this->open($req->cookies->get(self::SIGNUP_COOKIE), self::SIGNUP_MAX_AGE_MS)
            ?? throw Errors::rule('MICROSOFT_SIGNUP_EXPIRED', 'A confirmação da Microsoft expirou. Volte ao cadastro e escolha a Microsoft de novo.');
    }
}
