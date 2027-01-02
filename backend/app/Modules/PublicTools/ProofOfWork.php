<?php

namespace App\Modules\PublicTools;

use App\Core\Errors\AppError;
use Illuminate\Support\Facades\Redis;

/**
 * Desafio anti-robô hospedado no próprio servidor, sem script de terceiros: prova de trabalho no formato do ALTCHA.
 * O navegador procura `number` entre 0 e `maxnumber` tal que sha256(salt + number) === challenge; o servidor confere a
 * assinatura do desafio com a validade (HMAC com a ENCRYPTION_KEY), a validade (5 minutos, dentro do salt) e o uso
 * único (Redis).
 */
final class ProofOfWork
{
    public const MAX_NUMBER = 60000;

    private const TTL = 300;

    private static function key(): string
    {
        return 'altcha:'.(string) config('orvya.encryption_key');
    }

    private static function sign(string $challenge, string $expires): string
    {
        return hash_hmac('sha256', "$challenge.$expires", self::key());
    }

    /** @return array{algorithm: string, challenge: string, salt: string, maxnumber: int, signature: string} */
    public static function create(?int $number = null, ?int $now = null): array
    {
        $expires = ($now ?? time()) + self::TTL;
        $salt = bin2hex(random_bytes(12)).'?expires='.$expires;
        $number ??= random_int(1000, self::MAX_NUMBER);
        $challenge = hash('sha256', $salt.$number);

        return ['algorithm' => 'SHA-256', 'challenge' => $challenge, 'salt' => $salt, 'maxnumber' => self::MAX_NUMBER, 'signature' => self::sign($challenge, (string) $expires)];
    }

    /** Confere a solução (base64 do JSON `{algorithm, challenge, number, salt, signature}`); recusa com 403. */
    public static function verify(string $payload, ?int $now = null): void
    {
        $data = json_decode((string) base64_decode($payload, true), true);
        $fail = static fn () => new AppError(403, 'CHALLENGE_FAILED', 'Não foi possível confirmar que a busca veio de uma pessoa. Recarregue a página e tente de novo.');
        if (! is_array($data) || ($data['algorithm'] ?? null) !== 'SHA-256' || ! is_string($data['salt'] ?? null) || ! is_string($data['challenge'] ?? null) || ! is_string($data['signature'] ?? null) || ! is_numeric($data['number'] ?? null)) {
            throw $fail();
        }
        if (! preg_match('/\?expires=(\d+)$/', $data['salt'], $m) || (int) $m[1] < ($now ?? time())) {
            throw $fail();
        }
        $number = (int) $data['number'];
        if ($number < 0 || $number > self::MAX_NUMBER || ! hash_equals(hash('sha256', $data['salt'].$number), $data['challenge']) || ! hash_equals(self::sign($data['challenge'], $m[1]), $data['signature'])) {
            throw $fail();
        }
        // Uso único: a mesma solução não serve para outra busca.
        if (! Redis::connection()->set('altcha:used:'.$data['challenge'], '1', 'EX', self::TTL + 60, 'NX')) {
            throw $fail();
        }
    }
}
