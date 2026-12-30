<?php

namespace App\Modules\WhatsApp\Qr;

use App\Models\WhatsAppConnection;
use App\Models\WhatsAppConversation;
use App\Models\WhatsAppMessage;
use App\Modules\WhatsApp\Numbers;
use Illuminate\Support\Carbon;

/** Mensagem do aparelho conectado (ao vivo, do celular ou do histórico) no formato gravado em WhatsAppMessage. */
final class QrMessage
{
    /** Embalagens que guardam a mensagem de verdade em `message`. */
    private const WRAPPERS = ['ephemeralMessage', 'viewOnceMessage', 'viewOnceMessageV2', 'viewOnceMessageV2Extension', 'documentWithCaptionMessage', 'editedMessage'];

    private const MEDIA = ['imageMessage' => 'image', 'videoMessage' => 'video', 'ptvMessage' => 'video', 'audioMessage' => 'audio', 'documentMessage' => 'document', 'stickerMessage' => 'sticker', 'lottieStickerMessage' => 'sticker'];

    /** Não são mensagens: mudam outra ou só servem ao aplicativo. */
    private const SILENT = ['protocolMessage', 'reactionMessage', 'encReactionMessage', 'pollUpdateMessage', 'keepInChatMessage', 'pinInChatMessage', 'senderKeyDistributionMessage', 'messageContextInfo'];

    /** ID da mensagem dentro do ID completo: `{fromMe}_{conversa}_{ID}` ou, em grupo, `{fromMe}_{conversa}_{ID}_{autor}`. */
    public static function shortId(mixed $id): ?string
    {
        if (! is_string($id) || $id === '') {
            return null;
        }
        $parts = explode('_', $id);
        if (count($parts) < 3 || ! in_array($parts[0], ['true', 'false'], true)) {
            return $id;
        }
        $rest = array_slice($parts, 2);
        if (count($rest) > 1 && str_contains((string) end($rest), '@')) {
            array_pop($rest);
        }

        return implode('_', $rest);
    }

    /** O ID se repete quando dois números do escritório estão na mesma conversa: na coluna, vai com o número na frente. */
    public static function wamid(string $connectionId, ?string $shortId): ?string
    {
        return $shortId === null || $shortId === '' ? null : $connectionId.':'.$shortId;
    }

    /** ID completo de uma mensagem gravada, como o serviço pede para responder, reagir e marcar como lida. */
    public static function fullId(WhatsAppMessage $m, WhatsAppConversation $c): string
    {
        $id = substr((string) $m->wamid, strpos((string) $m->wamid, ':') + 1);

        return ($m->direction === 'OUT' ? 'true' : 'false').'_'.$c->chatId.'_'.$id.($m->direction === 'IN' && $m->authorId ? '_'.$m->authorId : '');
    }

    /**
     * Conversa da mensagem: pessoa ou grupo. Status, canais e listas de transmissão ficam de fora.
     *
     * @return array{chatId: string, isGroup: bool, waId: ?string, bsuid: ?string}|null
     */
    public static function chat(string $chatId, ?string $alternative, callable $phoneOf): ?array
    {
        $chatId = str_replace('@s.whatsapp.net', '@c.us', $chatId);
        if (preg_match('/^[\d-]+@g\.us$/D', $chatId)) {
            return ['chatId' => $chatId, 'isGroup' => true, 'waId' => null, 'bsuid' => $chatId];
        }
        if (str_ends_with($chatId, '@c.us')) {
            $waId = self::phone($chatId);

            return $waId === null ? null : ['chatId' => $chatId, 'isGroup' => false, 'waId' => $waId, 'bsuid' => null];
        }
        if (str_ends_with($chatId, '@lid')) {
            $waId = $alternative !== null && ! str_ends_with($alternative, '@lid') ? self::phone($alternative) : null;

            return ['chatId' => $chatId, 'isGroup' => false, 'waId' => $waId ?? self::phone($phoneOf($chatId)), 'bsuid' => $chatId];
        }

        return null;
    }

    /** Telefone de um endereço (`5511…:12@c.us`). */
    public static function phone(?string $jid): ?string
    {
        return $jid === null || str_ends_with($jid, '@lid') ? null : Numbers::digits((string) preg_replace('/[:@].*$/D', '', $jid));
    }

    /** O outro endereço da pessoa, que vem junto na mensagem quando a conversa usa o código interno. @param array<string, mixed> $m */
    public static function alternative(array $m): ?string
    {
        $info = (array) ($m['_data']['Info'] ?? []);
        $v = ($m['fromMe'] ?? false) === true ? ($info['RecipientAlt'] ?? null) : ($info['SenderAlt'] ?? null);

        return is_string($v) && $v !== '' ? $v : null;
    }

    /** @param array<string, mixed> $m @return array<string, mixed>|null colunas; null: não é mensagem */
    public static function parse(WhatsAppConnection $c, array $m): ?array
    {
        $id = self::shortId($m['id'] ?? null);
        if ($id === null) {
            return null;
        }
        $raw = (array) ($m['_data']['Message'] ?? []);
        for ($i = 0; $i < 4; $i++) {
            $wrapper = array_values(array_intersect(self::WRAPPERS, array_keys($raw)))[0] ?? null;
            $inner = $wrapper !== null ? ($raw[$wrapper]['message'] ?? null) : null;
            if (! is_array($inner)) {
                break;
            }
            $raw = $inner;
        }
        $text = static fn (mixed $v) => is_string($v) && trim($v) !== '' ? mb_substr($v, 0, 65536) : null;
        $kind = array_values(array_intersect(array_keys(self::MEDIA), array_keys($raw)))[0] ?? null;
        $part = $kind !== null ? (array) $raw[$kind] : [];
        $context = $part['contextInfo'] ?? $raw['extendedTextMessage']['contextInfo'] ?? [];
        $group = str_ends_with((string) ($m['from'] ?? ''), '@g.us');
        $forwarded = (is_array($context) && ($context['isForwarded'] ?? false) === true ? ['forwarded' => true] : []) + ($group && is_array($context) ? self::mentioned($context) : []);
        $author = $group && is_string($m['participant'] ?? null) && ($m['fromMe'] ?? false) !== true ? $m['participant'] : null;
        $out = [
            'wamid' => self::wamid($c->id, $id),
            'sentAt' => is_numeric($m['timestamp'] ?? null) ? Carbon::createFromTimestampUTC(self::seconds((int) $m['timestamp'])) : Carbon::now(),
            'replyToWamid' => self::wamid($c->id, self::shortId($m['replyTo']['id'] ?? null)),
            'type' => 'text', 'body' => null, 'payload' => $forwarded === [] ? null : $forwarded,
        ] + ($author !== null ? [
            'authorId' => mb_substr($author, 0, 120),
            'authorPhone' => self::phone($author) ?? self::phone(self::alternative($m)),
            'authorName' => mb_substr($text($m['_data']['Info']['PushName'] ?? null) ?? Numbers::display(self::phone($author) ?? self::phone(self::alternative($m))) ?? 'Participante', 0, 200),
        ] : []);
        if ($kind !== null || ($m['hasMedia'] ?? false) === true) {
            $type = self::MEDIA[$kind] ?? 'document';
            $mime = $m['media']['mimetype'] ?? $part['mimetype'] ?? null;
            $name = $type === 'document' ? ($part['fileName'] ?? $m['media']['filename'] ?? $part['title'] ?? null) : null;

            return array_merge($out, [
                'type' => $type === 'audio' && (($part['PTT'] ?? $part['ptt'] ?? false) === true) ? 'voice' : $type, 'body' => $text($part['caption'] ?? null),
                // O ID completo acha o arquivo no WhatsApp a qualquer hora, enquanto ele existir lá.
                'mediaId' => (string) $m['id'], 'mediaStatus' => 'PENDING',
                'mediaMime' => is_string($mime) ? mb_substr(trim(explode(';', $mime)[0]), 0, 120) : null,
                'mediaName' => is_string($name) && $name !== '' ? mb_substr(basename(str_replace('\\', '/', $name)), 0, 200) : null,
            ]);
        }
        if (isset($m['location']['latitude'], $m['location']['longitude'])) {
            $l = $m['location'];

            return array_merge($out, ['type' => 'location', 'body' => $text(trim(($l['name'] ?? '').' '.($l['address'] ?? ''))), 'payload' => $forwarded + ['latitude' => (float) $l['latitude'], 'longitude' => (float) $l['longitude']]]);
        }
        $cards = array_values(array_filter(array_map(self::card(...), array_filter((array) ($m['vCards'] ?? []), 'is_string'))));
        if ($cards !== []) {
            return array_merge($out, ['type' => 'contacts', 'body' => $text(implode(', ', array_column($cards, 'name'))), 'payload' => $forwarded + ['contacts' => array_slice($cards, 0, 20)]]);
        }
        $body = $text($m['body'] ?? null) ?? $text($raw['conversation'] ?? null) ?? $text($raw['extendedTextMessage']['text'] ?? null);
        if ($body !== null) {
            return ['body' => $body] + $out;
        }

        return $raw !== [] && array_diff(array_keys($raw), self::SILENT) === [] ? null : ['type' => 'unsupported'] + $out;
    }

    /** Quem foi marcado no texto. @param array<string, mixed> $context @return array<string, mixed> */
    private static function mentioned(array $context): array
    {
        $ids = array_values(array_unique(array_filter(array_map(GroupPeople::id(...), (array) ($context['mentionedJID'] ?? $context['mentionedJid'] ?? [])))));

        return array_filter(['mentions' => array_slice($ids, 0, 200), 'mentionAll' => (int) ($context['nonJIDMentions'] ?? $context['nonJidMentions'] ?? 0) > 0]);
    }

    /** O serviço manda segundos; o histórico, às vezes, milissegundos. */
    private static function seconds(int $timestamp): int
    {
        return $timestamp > 100_000_000_000 ? intdiv($timestamp, 1000) : $timestamp;
    }

    /** @return array{name: string, phones: list<string>}|null */
    private static function card(string $vcard): ?array
    {
        $lines = preg_split('/\r\n|\n|\r/', $vcard) ?: [];
        $name = '';
        $phones = [];
        foreach ($lines as $line) {
            if (preg_match('/^FN[^:]*:(.+)$/iD', $line, $x)) {
                $name = trim(stripcslashes($x[1]));
            } elseif (preg_match('/^(?:item\d+\.)?TEL[^:]*:(.+)$/iD', $line, $x)) {
                $phones[] = mb_substr(trim($x[1]), 0, 40);
            }
        }

        return $name === '' && $phones === [] ? null : ['name' => mb_substr($name !== '' ? $name : $phones[0], 0, 200), 'phones' => array_slice($phones, 0, 10)];
    }
}
