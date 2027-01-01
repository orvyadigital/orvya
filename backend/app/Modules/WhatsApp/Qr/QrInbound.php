<?php

namespace App\Modules\WhatsApp\Qr;

use App\Models\WhatsAppConnection;
use App\Models\WhatsAppQrSession;
use App\Modules\WhatsApp\ConversationStore;
use App\Modules\WhatsApp\InboundService;
use App\Modules\WhatsApp\Numbers;
use Illuminate\Support\Carbon;
use RuntimeException;

/** Eventos do aparelho conectado: situação da sessão, mensagens, confirmações, reações, edições e exclusões. */
class QrInbound
{
    private const ACKS = [-1 => 'failed', 1 => 'sent', 2 => 'delivered', 3 => 'read', 4 => 'played'];

    public function __construct(private QrConnection $sessions, private QrPlatform $platform, private InboundService $inbound, private QrGroups $groups) {}

    /** @param array<string, mixed> $body @param bool $last não espera mais pelo que ainda não chegou */
    public function handle(WhatsAppQrSession $s, array $body, bool $last): void
    {
        $event = (string) ($body['event'] ?? '');
        $p = (array) ($body['payload'] ?? []);
        if ($event === 'session.status') {
            $at = is_numeric($body['timestamp'] ?? null) ? Carbon::createFromTimestampMsUTC((int) $body['timestamp']) : Carbon::now();
            $this->sessions->status($s, (string) ($p['status'] ?? ''), (array) ($body['me'] ?? []), (array) ($p['data'] ?? []), $at);

            return;
        }
        $c = $s->connectionId ? WhatsAppConnection::query()->where('id', $s->connectionId)->first() : null;
        if (! $c) {
            if (! $last) {
                throw new RuntimeException('Mensagem de um número que ainda está sendo conectado.');
            }

            return;
        }
        $at = is_numeric($body['timestamp'] ?? null) ? ['timestamp' => (string) intdiv((int) $body['timestamp'], 1000)] : [];
        $from = (string) ($p['after']['from'] ?? $p['before']['from'] ?? $p['from'] ?? '');
        // De onde o Orvya não guarda (grupo desligado, status, canal), a mensagem nunca chega: não há o que esperar.
        $final = $last || ($from !== '' && ! preg_match('/@(c\.us|s\.whatsapp\.net|lid)$/D', $from) && ! ($c->groupsEnabled && str_ends_with($from, '@g.us')));
        match ($event) {
            'message.any' => $this->message($c, $this->platform->client($s->name), $p),
            'message.ack' => $this->ack($c, $p, $last),
            'message.ack.group' => $this->groupAck($c, $p, $last),
            'group.v2.join', 'group.v2.update', 'group.v2.participants' => $this->groups->event($c, $this->platform->client($s->name), $event, $p),
            'message.reaction' => $this->change($c, $p, $final, $at + ['type' => 'reaction', 'reaction' => ['message_id' => self::target($c, $p['reaction']['messageId'] ?? null), 'emoji' => (string) ($p['reaction']['text'] ?? '')] + self::reactor($p)]),
            'message.edited' => $this->change($c, $p, $final, $at + ['type' => 'edit', 'edit' => ['original_message_id' => self::target($c, $p['editedMessageId'] ?? null), 'message' => ['text' => ['body' => (string) ($p['body'] ?? '')]]]]),
            'message.revoked' => $this->change($c, ['fromMe' => $p['after']['fromMe'] ?? $p['fromMe'] ?? false], $final, ['type' => 'revoke', 'admin' => str_ends_with($from, '@g.us'), 'revoke' => ['original_message_id' => self::target($c, $p['revokedMessageId'] ?? null)]]),
            default => null,
        };
    }

    private static function target(WhatsAppConnection $c, mixed $id): string
    {
        return (string) QrMessage::wamid($c->id, QrMessage::shortId($id));
    }

    /** Em grupo, de quem é a reação. @param array<string, mixed> $p @return array{from?: string} */
    private static function reactor(array $p): array
    {
        $id = str_ends_with((string) ($p['from'] ?? ''), '@g.us') ? GroupPeople::id($p['participant'] ?? null) : null;

        return $id !== null ? ['from' => $id] : [];
    }

    /** @param array<string, mixed> $p @param array<string, mixed> $change no formato da Meta, que o módulo já entende */
    private function change(WhatsAppConnection $c, array $p, bool $last, array $change): void
    {
        $missing = false;
        $this->inbound->special($c, $change, ($p['fromMe'] ?? false) === true ? 'out' : 'in', null, null, $missing);
        if ($missing && ! $last) {
            throw new RuntimeException('Mudança de uma mensagem que ainda não chegou.');
        }
    }

    /** @param array<string, mixed> $m */
    private function message(WhatsAppConnection $c, WahaClient $client, array $m): void
    {
        $mine = ($m['fromMe'] ?? false) === true;
        // O que o próprio Orvya enviou já está gravado.
        if ($mine && ($m['source'] ?? null) === 'api') {
            return;
        }
        $chat = QrMessage::chat((string) ($m['from'] ?? ''), QrMessage::alternative($m), $client->phoneOf(...));
        if ($chat === null || ($chat['isGroup'] && ! $c->groupsEnabled) || self::self($c, $chat['waId'])) {
            return;
        }
        $data = QrMessage::parse($c, $m);
        if ($data === null) {
            return;
        }
        $this->inbound->save($c, $data, $chat['waId'], $chat['bsuid'], $this->name($c, $client, $chat, $m, $mine), $mine ? 'OUT' : 'IN', $mine ? 'PHONE' : 'CUSTOMER', $mine ? 'SENT' : 'RECEIVED', ['chatId' => $chat['chatId'], 'isGroup' => $chat['isGroup']]);
    }

    /** Conversa consigo mesmo é bloco de notas, não atendimento. */
    public static function self(WhatsAppConnection $c, ?string $waId): bool
    {
        return $waId !== null && Numbers::key($waId) === Numbers::key(substr($c->phoneNumberId, 3));
    }

    /** O nome da agenda do celular vale mais que o do perfil. @param array<string, mixed> $chat @param array<string, mixed> $m */
    private function name(WhatsAppConnection $c, WahaClient $client, array $chat, array $m, bool $mine): ?string
    {
        if ($chat['isGroup']) {
            return $this->groups->ensure($c, $client, $chat['chatId'])->profileName ?? 'Grupo';
        }
        $agenda = $chat['waId'] !== null ? ConversationStore::knownName($c->id, $chat['waId']) : null;
        $profile = $m['_data']['Info']['PushName'] ?? null;

        return $agenda ?? (! $mine && is_string($profile) ? $profile : null);
    }

    /** @param array<string, mixed> $p */
    private function ack(WhatsAppConnection $c, array $p, bool $last): void
    {
        $status = self::ACKS[(int) ($p['ack'] ?? 0)] ?? null;
        if (($p['fromMe'] ?? false) !== true || $status === null) {
            return;
        }
        if (! $this->inbound->status($c, ['id' => self::target($c, $p['id'] ?? null), 'status' => $status]) && ! $last) {
            throw new RuntimeException('Situação de uma mensagem que ainda não chegou.');
        }
    }

    /** Confirmação de cada pessoa do grupo. @param array<string, mixed> $p */
    private function groupAck(WhatsAppConnection $c, array $p, bool $last): void
    {
        $status = self::ACKS[(int) ($p['ack'] ?? 0)] ?? null;
        if (($p['fromMe'] ?? false) !== true || $status === null) {
            return;
        }
        $wamid = self::target($c, $p['id'] ?? null);
        $who = GroupPeople::id($p['participant'] ?? null);
        $at = $p['_data']['Timestamp'] ?? null;
        $found = in_array($status, ['delivered', 'read', 'played'], true) && $who !== null
            ? $this->groups->receipt($c, $this->inbound, $wamid, $who, $status !== 'delivered', is_string($at) ? Carbon::parse($at)->utc() : Carbon::now())
            : $this->inbound->status($c, ['id' => $wamid, 'status' => $status], quiet: true);
        if (! $found && ! $last) {
            throw new RuntimeException('Situação de uma mensagem que ainda não chegou.');
        }
    }
}
