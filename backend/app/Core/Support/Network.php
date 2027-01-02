<?php

namespace App\Core\Support;

/** Regras de IP: listas de acesso e a faixa pela qual as tentativas são contadas. */
final class Network
{
    /** Forma binária do IP; endereço IPv4 mapeado em IPv6 vira IPv4. */
    private static function packed(string $ip): ?string
    {
        if (! filter_var($ip, FILTER_VALIDATE_IP)) {
            return null;
        }
        $bin = (string) inet_pton($ip);
        if (strlen($bin) === 16 && substr($bin, 0, 12) === "\0\0\0\0\0\0\0\0\0\0\xff\xff") {
            return substr($bin, 12);
        }

        return $bin;
    }

    private static function matches(string $ip, string $network, int $bits): bool
    {
        if (strlen($ip) !== strlen($network) || $bits > strlen($ip) * 8) {
            return false;
        }
        $bytes = intdiv($bits, 8);
        if (substr($ip, 0, $bytes) !== substr($network, 0, $bytes)) {
            return false;
        }
        $rest = $bits % 8;
        if ($rest === 0) {
            return true;
        }
        $mask = 0xFF << (8 - $rest) & 0xFF;

        return (ord($ip[$bytes]) & $mask) === (ord($network[$bytes]) & $mask);
    }

    /**
     * Origem de um acesso para contar tentativas: o endereço IPv4 ou a faixa /64 do IPv6, que é o que cada conexão recebe.
     * Trocar de endereço dentro da própria faixa não recomeça a contagem.
     */
    public static function origin(string $ip): string
    {
        $bin = self::packed($ip);
        if ($bin === null) {
            return $ip;
        }

        return strlen($bin) === 4 ? (string) inet_ntop($bin) : inet_ntop(substr($bin, 0, 8).str_repeat("\0", 8)).'/64';
    }

    /** IPv4, IPv6 e IPv4 mapeado em IPv6. Regra malformada nunca casa: numa lista preenchida, isso nega. */
    public static function ipInCidr(string $ip, string $cidr): bool
    {
        $parts = explode('/', $cidr);
        if (count($parts) > 2 || (isset($parts[1]) && ! ctype_digit($parts[1]))) {
            return false;
        }
        $address = self::packedRaw($parts[0]);
        $target = self::packed($ip);
        if ($address === null || $target === null) {
            return false;
        }
        $bits = isset($parts[1]) ? (int) $parts[1] : strlen($address) * 8;
        if (strlen($address) === 16 && strlen($target) === 4) {
            return false;
        }

        return self::matches($target, $address, $bits);
    }

    private static function packedRaw(string $ip): ?string
    {
        return filter_var($ip, FILTER_VALIDATE_IP) ? (string) inet_pton($ip) : null;
    }

    /** Lista vazia não restringe. Preenchida, exige um IP conhecido dentro de alguma faixa. */
    public static function ipAllowed(?string $ip, mixed $list): bool
    {
        if (! is_array($list) || $list === []) {
            return true;
        }
        if (! $ip) {
            return false;
        }
        foreach ($list as $cidr) {
            if (is_string($cidr) && self::ipInCidr($ip, $cidr)) {
                return true;
            }
        }

        return false;
    }
}
