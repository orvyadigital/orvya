<?php

namespace App\Modules\Atende;

use Illuminate\Support\Carbon;

/** Reduz as respostas do app ao que o assistente precisa: sem segredos nem campos vazios, com listas e textos curtos. */
final class AssistantView
{
    private const MAX_BYTES = 24000;

    /** Itens por lista, da maior para a menor, até a resposta caber. */
    private const LIST_SIZES = [15, 8, 4, 2];

    private const MAX_TEXT = 600;

    /** Segredos e endereços que dão acesso, imagens embutidas e identificadores sem uso na conversa. */
    private const HIDDEN = '/pass(word)?|secret|token(?!s)|apiKey|hash|Enc$|^ical|^encodedImage$|^pixQrCode$|^tenantId$|^asaas|Key$|^quoteToken$/i';

    private const ZONE = 'America/Sao_Paulo';

    /** O dia da semana vai escrito, porque o assistente erra ao calcular. */
    private const WEEKDAYS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];

    public static function of(mixed $data): mixed
    {
        $view = null;
        foreach (self::LIST_SIZES as $size) {
            $view = self::reduce($data, $size);
            if (self::fits($view)) {
                return $view;
            }
        }

        return $view;
    }

    private static function fits(mixed $view): bool
    {
        return strlen((string) json_encode($view, JSON_UNESCAPED_UNICODE)) <= self::MAX_BYTES;
    }

    private static function date(Carbon $date, string $format): string
    {
        return $date->format($format).' ('.self::WEEKDAYS[$date->dayOfWeek].')';
    }

    private static function reduce(mixed $value, int $listSize): mixed
    {
        if (is_string($value)) {
            return self::text($value);
        }
        if (! is_array($value)) {
            return $value;
        }
        if (array_is_list($value)) {
            $items = array_map(static fn ($item) => self::reduce($item, $listSize), array_slice($value, 0, $listSize));
            $hidden = count($value) - count($items);

            return $hidden > 0 ? [...$items, "e mais $hidden não mostrados; use a busca ou o id para ver um deles"] : $items;
        }
        $out = [];
        foreach ($value as $key => $item) {
            if ($item === null || $item === '' || $item === [] || preg_match(self::HIDDEN, (string) $key)) {
                continue;
            }
            $out[$key] = self::reduce($item, $listSize);
        }

        return $out;
    }

    private static function text(string $value): string
    {
        if (preg_match('/^(\d{4})-(\d{2})-(\d{2})(T[\d:.]+(Z|[+-]\d{2}:\d{2}))?$/', $value, $m)) {
            // Meia-noite UTC é como o app guarda um dia sem hora.
            $dayOnly = ! isset($m[4]) || preg_match('/^T00:00:00(\.0+)?(Z|\+00:00)$/', $m[4]);

            return $dayOnly ? self::date(Carbon::parse("$m[1]-$m[2]-$m[3]"), 'd/m/Y') : self::date(Carbon::parse($value)->timezone(self::ZONE), 'd/m/Y H:i');
        }
        $plain = str_contains($value, '</') ? trim(html_entity_decode(strip_tags(str_replace('</p>', "\n", $value)))) : $value;

        return mb_strlen($plain) > self::MAX_TEXT ? mb_substr($plain, 0, self::MAX_TEXT).'…' : $plain;
    }
}
