<?php

namespace App\Modules\WhatsApp;

use Illuminate\Support\Carbon;

/** Mensagem da Meta (recebida, eco do celular ou histórico) no formato gravado em WhatsAppMessage. */
final class MessageParser
{
    public const MEDIA = ['image', 'video', 'audio', 'voice', 'document', 'sticker'];

    private const LABELS = [
        'image' => 'Foto', 'video' => 'Vídeo', 'audio' => 'Áudio', 'voice' => 'Mensagem de voz', 'document' => 'Documento', 'sticker' => 'Figurinha',
        'location' => 'Localização', 'contacts' => 'Contato', 'template' => 'Modelo', 'media' => 'Mídia antiga', 'unsupported' => 'Mensagem que só abre no celular',
    ];

    /** Prévia da lista de conversas e do aviso. */
    public static function preview(string $type, ?string $body): string
    {
        $label = self::LABELS[$type] ?? null;
        $text = trim((string) preg_replace('/\s+/u', ' ', (string) $body));

        return mb_substr($label === null ? $text : ($text === '' ? $label : "$label: $text"), 0, 160);
    }

    /** @param array<string, mixed> $m @return array<string, mixed> */
    public static function parse(array $m): array
    {
        $type = (string) ($m['type'] ?? 'unsupported');
        $part = is_array($m[$type] ?? null) ? $m[$type] : [];
        $forwarded = ($m['context']['forwarded'] ?? false) === true || ($m['context']['frequently_forwarded'] ?? false) === true ? ['forwarded' => true] : [];
        $out = [
            'wamid' => isset($m['id']) ? (string) $m['id'] : null,
            'sentAt' => is_numeric($m['timestamp'] ?? null) ? Carbon::createFromTimestampUTC((int) $m['timestamp']) : Carbon::now(),
            'replyToWamid' => isset($m['context']['id']) && is_string($m['context']['id']) ? $m['context']['id'] : null,
            'type' => 'text', 'body' => null, 'payload' => $forwarded === [] ? null : $forwarded,
        ];
        $text = static fn (mixed $v) => is_string($v) && $v !== '' ? mb_substr($v, 0, 65536) : null;
        if (in_array($type, ['image', 'video', 'audio', 'document', 'sticker'], true)) {
            $id = isset($part['id']) ? (string) $part['id'] : null;

            return array_merge($out, [
                'type' => $type === 'audio' && ($part['voice'] ?? false) === true ? 'voice' : $type, 'body' => $text($part['caption'] ?? null),
                'mediaId' => $id, 'mediaStatus' => $id === null ? 'EXPIRED' : 'PENDING',
                'mediaMime' => isset($part['mime_type']) ? mb_substr(trim(explode(';', (string) $part['mime_type'])[0]), 0, 120) : null,
                'mediaName' => isset($part['filename']) ? mb_substr(basename(str_replace('\\', '/', (string) $part['filename'])), 0, 200) : null,
            ]);
        }

        return array_merge($out, match ($type) {
            'text' => ['body' => $text($part['body'] ?? null) ?? ''],
            'button' => ['body' => $text($part['text'] ?? null) ?? ''],
            'interactive' => ['body' => $text($part['button_reply']['title'] ?? $part['list_reply']['title'] ?? $part['nfm_reply']['body'] ?? $part['body']['text'] ?? null) ?? ''],
            'location' => ['type' => 'location', 'body' => $text(trim(($part['name'] ?? '').' '.($part['address'] ?? ''))), 'payload' => $forwarded + ['latitude' => (float) ($part['latitude'] ?? 0), 'longitude' => (float) ($part['longitude'] ?? 0)]],
            'contacts' => ['type' => 'contacts', 'body' => $text(implode(', ', array_filter(array_map(static fn ($c) => $c['name']['formatted_name'] ?? null, array_filter($part, 'is_array'))))),
                'payload' => $forwarded + ['contacts' => array_slice(array_values(array_map(static fn ($c) => ['name' => mb_substr((string) ($c['name']['formatted_name'] ?? ''), 0, 200), 'phones' => array_values(array_map(static fn ($p) => mb_substr((string) ($p['phone'] ?? ''), 0, 40), array_filter((array) ($c['phones'] ?? []), 'is_array')))], array_filter($part, 'is_array'))), 0, 20)]],
            'template' => ['type' => 'template', 'body' => $text($part['name'] ?? null)],
            'media_placeholder' => ['type' => 'media', 'mediaStatus' => 'EXPIRED'],
            default => ['type' => 'unsupported'],
        });
    }
}
