<?php

namespace App\Modules\Auth;

use App\Core\Http\Controller;
use App\Core\Http\ResponseCookies;
use App\Core\Services\SessionService;
use App\Core\Shared\Origin;
use App\Core\Support\Crypto;
use App\Core\Support\Js;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Redis;
use Symfony\Component\HttpFoundation\Cookie;
use Throwable;

/**
 * O que é igual nos acessos em que a página inteira vai ao provedor e volta (Google e Microsoft): o destino interno, a tela
 * que recebe o erro, o estado cifrado em cookie e a origem do cadastro guardada no servidor. Cada serviço define
 * `ERROR_PARAM`, `COOKIE_PATH`, `ORIGIN_PREFIX` e `ORIGIN_TTL`.
 */
trait ProviderFlow
{
    /**
     * Destinos internos aceitos em `next`: só caminhos do próprio app (sem esquema, host, `//`,
     * barra invertida, espaços ou caracteres de controle), evitando redirecionamento aberto.
     */
    public static function safeNextPath(mixed $v): ?string
    {
        if (! is_string($v) || $v === '' || Js::length($v) > 512) {
            return null;
        }
        if (! preg_match('/^\/(app|portal|superadmin)(?:[\/?#]|$)/D', $v)) {
            return null;
        }
        if (preg_match('/[\\\\\s\x00-\x1f\x7f]/u', $v) || str_contains($v, '//') || preg_match('/%(2f|5c)/i', $v)) {
            return null;
        }

        return $v;
    }

    private static function encodeUriComponent(string $value): string
    {
        return strtr(rawurlencode($value), ['%21' => '!', '%27' => "'", '%28' => '(', '%29' => ')', '%2A' => '*']);
    }

    /**
     * Tela de origem de cada fluxo, para onde voltam os erros (`?<ERROR_PARAM>=<código>`).
     *
     * @param  array{purpose?: ?string, next?: ?string, invite?: ?string}|null  $st
     */
    public static function originPath(?array $st): string
    {
        switch ($st['purpose'] ?? null) {
            case 'SIGNUP':
                return '/signup';
            case 'INVITE':
                return Js::truthy($st['invite'] ?? null) ? '/invite/'.self::encodeUriComponent($st['invite']) : '/login';
            case 'LINK':
                return '/app/profile/security';
            default:
                $next = self::safeNextPath($st['next'] ?? null);

                return $next !== null ? '/login?'.http_build_query(['next' => $next]) : '/login';
        }
    }

    /** @param array{purpose?: ?string, next?: ?string, invite?: ?string}|null $st */
    public static function errorPath(?array $st, string $code): string
    {
        $origin = self::originPath($st);

        return $origin.(str_contains($origin, '?') ? '&' : '?').self::ERROR_PARAM.'='.self::encodeUriComponent($code);
    }

    /** Destino absoluto no app: os redirecionamentos só apontam para APP_URL ou para o provedor. */
    public function appUrl(string $path): string
    {
        return rtrim((string) config('orvya.app_url'), '/').(str_starts_with($path, '/') ? $path : '/login');
    }

    private function seal(array $value): string
    {
        return Crypto::encrypt(json_encode($value, Controller::JSON_FLAGS));
    }

    /** @return array<string, mixed>|null */
    private function open(mixed $raw, int $maxAgeMs): ?array
    {
        if (! is_string($raw) || Js::length($raw) > 4096) {
            return null;
        }
        try {
            $v = json_decode(Crypto::decrypt($raw), true, 512, JSON_THROW_ON_ERROR);
            if (! is_array($v) || ($v['v'] ?? null) !== 1 || (! is_int($v['iat'] ?? null) && ! is_float($v['iat'] ?? null)) || Js::now() - $v['iat'] > $maxAgeMs || $v['iat'] > Js::now() + 60000) {
                return null;
            }

            return $v;
        } catch (Throwable) {
            return null;
        }
    }

    private function setCookie(string $name, string $value, int $maxAgeMs): void
    {
        ResponseCookies::queue(new Cookie($name, $value, time() + (int) ($maxAgeMs / 1000), self::COOKIE_PATH, null, SessionService::secureCookies(), true, false, Cookie::SAMESITE_LAX));
    }

    private function clearCookie(string $name): void
    {
        ResponseCookies::queue(Cookie::create($name)->withValue('')->withExpires(1)->withPath(self::COOKIE_PATH)->withSecure(SessionService::secureCookies())->withHttpOnly(true)->withSameSite(Cookie::SAMESITE_LAX));
    }

    /**
     * Cadastro ou entrada com origem na URL (`/auth/<provedor>/start?purpose=SIGNUP&utm_source=…`): a origem
     * fica no servidor (Redis, 30 minutos) e só uma referência aleatória vai no estado do fluxo.
     *
     * @return array{originRef?: string}
     */
    private function keepOrigin(Request $req, string $purpose): array
    {
        $origin = Origin::sanitize($req->query());
        if (! in_array($purpose, ['SIGNUP', 'LOGIN'], true) || $origin === []) {
            return [];
        }
        try {
            $ref = Crypto::token(16);
            Redis::connection()->setex(self::ORIGIN_PREFIX.$ref, self::ORIGIN_TTL, json_encode($origin, JSON_UNESCAPED_SLASHES));

            return ['originRef' => $ref];
        } catch (Throwable $e) {
            report($e);

            return [];
        }
    }

    /** @return array<string, string> a origem guardada (uso único), ou vazio */
    private function takeOrigin(mixed $ref): array
    {
        if (! is_string($ref) || ! preg_match('/^[A-Za-z0-9_-]{8,64}$/D', $ref)) {
            return [];
        }
        try {
            $redis = Redis::connection();
            $raw = $redis->get(self::ORIGIN_PREFIX.$ref);
            $redis->del(self::ORIGIN_PREFIX.$ref);
            $data = is_string($raw) ? json_decode($raw, true) : null;

            return Origin::sanitize(is_array($data) ? $data : null);
        } catch (Throwable $e) {
            report($e);

            return [];
        }
    }
}
