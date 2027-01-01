<?php

namespace App\Modules\WhatsApp;

use App\Core\Support\Phone;

/**
 * Números do WhatsApp (só dígitos, com o DDI). No Brasil, a Meta identifica muitos celulares sem o nono dígito, e o
 * cadastro do escritório traz com ele: a comparação é pelo DDD e pelos oito últimos dígitos. Só vale para celular: sem o
 * nono dígito ele começa com 6 a 9, e o fixo, com 2 a 5.
 */
final class Numbers
{
    private const MOBILE = '/^55([1-9]\d)9?([6-9]\d{7})$/D';

    public static function digits(?string $value): ?string
    {
        $d = (string) preg_replace('/\D+/', '', (string) $value);

        return preg_match('/^[1-9]\d{6,14}$/D', $d) ? $d : null;
    }

    /** Chave de comparação: iguais com e sem o nono dígito. */
    public static function key(string $digits): string
    {
        return preg_match(self::MOBILE, $digits, $m) ? "55{$m[1]}{$m[2]}" : $digits;
    }

    /** @return list<string> as formas do mesmo número */
    public static function variants(string $digits): array
    {
        return preg_match(self::MOBILE, $digits, $m) ? ["55{$m[1]}{$m[2]}", "55{$m[1]}9{$m[2]}"] : [$digits];
    }

    public static function display(?string $digits): ?string
    {
        if ($digits === null) {
            return null;
        }
        if (preg_match('/^55([1-9]\d)(\d{4,5})(\d{4})$/D', $digits, $m)) {
            return "({$m[1]}) {$m[2]}-{$m[3]}";
        }

        return '+'.$digits;
    }

    /** Telefone do cadastro para o formato do envio. */
    public static function fromContact(?string $phone): ?string
    {
        return Phone::e164($phone);
    }
}
