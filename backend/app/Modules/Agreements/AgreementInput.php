<?php

namespace App\Modules\Agreements;

/** Lê o corpo das ferramentas pela definição de cada uma: só os dados declarados, no tipo certo e com tamanho limitado. */
final class AgreementInput
{
    /**
     * @param  array<string, mixed>  $schema
     * @return array<string, mixed>
     */
    public static function read(mixed $body, array $schema): array
    {
        $input = self::object($body, $schema);
        foreach ($schema['required'] as $key) {
            if (! isset($input[$key])) {
                throw self::invalid("falta informar $key.");
            }
        }

        return $input;
    }

    /**
     * @param  array<string, mixed>  $schema
     * @return array<string, mixed>
     */
    private static function object(mixed $body, array $schema): array
    {
        $out = [];
        foreach (is_array($body) ? $body : [] as $key => $value) {
            $known = $schema['properties'][$key] ?? throw self::invalid('dado desconhecido: '.preg_replace('/[^\w-]/', '', mb_substr((string) $key, 0, 40)).'. Mande só os que a ferramenta descreve.');
            $read = self::value((string) $key, $value, $known);
            if ($read !== null) {
                $out[$key] = $read;
            }
        }

        return $out;
    }

    /** @param array<string, mixed> $schema */
    private static function value(string $key, mixed $value, array $schema): mixed
    {
        if ($value === null || $value === '') {
            return null;
        }
        if ($schema['type'] === 'array') {
            if (! is_array($value) || ! array_is_list($value) || count($value) > $schema['maxItems']) {
                throw self::invalid("$key precisa ser uma lista com até {$schema['maxItems']} itens.");
            }

            return array_map(static fn ($item) => self::read($item, $schema['items']), $value);
        }
        if ($schema['type'] === 'boolean') {
            return match (is_string($value) ? mb_strtolower(trim($value)) : $value) {
                true, 'sim', 'true' => true, false, 'não', 'nao', 'false' => false,
                default => throw self::invalid("$key precisa ser sim ou não."),
            };
        }
        if ($schema['type'] === 'integer') {
            $number = is_string($value) && preg_match('/^\d{1,12}$/D', trim($value)) ? (int) $value : $value;
            if (! is_int($number) || $number < 0 || $number > 999_999_999_999) {
                throw self::invalid("$key precisa ser um número inteiro.");
            }

            return $number;
        }
        if (! is_string($value) && ! is_int($value)) {
            throw self::invalid("$key precisa ser um texto.");
        }
        $text = trim((string) $value);
        if (! mb_check_encoding($text, 'UTF-8') || mb_strlen($text) > $schema['maxLength']) {
            throw self::invalid("$key passou de {$schema['maxLength']} letras.");
        }

        return $text === '' ? null : $text;
    }

    private static function invalid(string $sentence): AgreementRefusal
    {
        return new AgreementRefusal(AgreementRefusal::UNAVAILABLE, "o pedido chegou incompleto ou errado: $sentence");
    }
}
