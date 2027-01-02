<?php

namespace App\Modules\WhatsApp;

use App\Core\Database\Db;
use App\Models\Contact;
use App\Models\WhatsAppConnection;
use App\Models\WhatsAppConversation;
use Illuminate\Support\Facades\Cache;

/** Encontra ou cria a conversa de um número com uma pessoa e a liga ao contato do cadastro. */
class ConversationStore
{
    /**
     * Chamar dentro de `Db::tx`: a trava faz duas mensagens da mesma pessoa, ao mesmo tempo, caírem na mesma conversa.
     * O BSUID identifica a pessoa mesmo sem o telefone; o telefone vale com e sem o nono dígito.
     */
    public function resolve(WhatsAppConnection $c, ?string $waId, ?string $bsuid, ?string $name): ?WhatsAppConversation
    {
        if ($waId === null && $bsuid === null) {
            return null;
        }
        // Uma trava por número conectado: a mesma pessoa pode chegar ora pelo telefone, ora só pelo BSUID.
        Db::app()->statement('SELECT pg_advisory_xact_lock(hashtextextended(?, 0))', ['whatsapp-conversation:'.$c->id]);
        $row = $bsuid !== null ? WhatsAppConversation::query()->where('connectionId', $c->id)->where('bsuid', $bsuid)->first() : null;
        $byPhone = $waId !== null ? WhatsAppConversation::query()->where('connectionId', $c->id)->whereIn('waId', Numbers::variants($waId))->first() : null;
        $row ??= $byPhone;
        $phone = $waId ?? $row?->waId;
        // O nome da agenda do celular vale mais que o do perfil, que vem em cada mensagem.
        $agenda = $phone !== null ? self::knownName($c->id, $phone) : null;
        $name = $agenda ?? $name;
        $name = $name !== null && trim($name) !== '' ? mb_substr(trim($name), 0, 200) : null;
        // A Meta só manda a agenda ao conectar e quando ela muda: a conversa guarda que o nome é de lá. O QR Code a relê todo dia.
        $fromAgenda = $agenda !== null && $c->mode !== 'QR';
        if ($row) {
            if ($row->nameFromAgenda && $agenda === null && $c->mode !== 'QR') {
                $name = null;
            }
            $patch = array_filter([
                'waId' => $row->waId === null && $byPhone === null ? $waId : null,
                'bsuid' => $row->bsuid === null ? $bsuid : null,
                'profileName' => $name !== $row->profileName ? $name : null,
                'nameFromAgenda' => $fromAgenda && ! $row->nameFromAgenda ? true : null,
            ], static fn ($v) => $v !== null);
            if ($patch !== []) {
                $row->update($patch);
            }

            return $row;
        }

        return WhatsAppConversation::query()->create([
            'tenantId' => $c->tenantId, 'connectionId' => $c->id, 'waId' => $waId, 'bsuid' => $bsuid, 'profileName' => $name,
            'nameFromAgenda' => $fromAgenda, 'contactId' => $waId !== null ? self::onlyMatch($waId) : null,
        ]);
    }

    /** Contatos do cadastro com este telefone. @return list<array{id: string, name: string, isClient: bool}> */
    public static function matches(string $waId, int $limit = 5): array
    {
        $key = Numbers::key($waId);
        $rows = Contact::query()->whereNull('deletedAt')
            ->whereRaw('EXISTS (SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(phones) = \'array\' THEN phones ELSE \'[]\'::jsonb END) p WHERE right(regexp_replace(coalesce(p->>\'number\', \'\'), \'\D\', \'\', \'g\'), 8) = ?)', [substr($waId, -8)])
            ->orderBy('createdAt')->limit(50)->get(['id', 'name', 'isClient', 'phones']);
        $out = [];
        foreach ($rows as $r) {
            foreach ((array) $r->phones as $p) {
                $digits = Numbers::fromContact(is_array($p) ? (string) ($p['number'] ?? '') : '');
                if ($digits !== null && Numbers::key($digits) === $key) {
                    $out[] = ['id' => $r->id, 'name' => $r->name, 'isClient' => $r->isClient];
                    break;
                }
            }
        }

        return array_slice($out, 0, $limit);
    }

    /** Dois contatos com o mesmo telefone: quem atende escolhe. */
    public static function onlyMatch(string $waId): ?string
    {
        $found = self::matches($waId, 2);

        return count($found) === 1 ? $found[0]['id'] : null;
    }

    /**
     * Nome da agenda do celular: só fica por 30 dias, à espera da conversa. Quem está na agenda e nunca conversou com o
     * escritório não vira registro no Orvya.
     */
    public static function rememberName(string $connectionId, string $waId, string $name): void
    {
        Cache::put(self::nameKey($connectionId, $waId), mb_substr($name, 0, 200), 30 * 86400);
    }

    public static function knownName(string $connectionId, string $waId): ?string
    {
        $name = Cache::get(self::nameKey($connectionId, $waId));

        return is_string($name) ? $name : null;
    }

    /** Vários de uma vez, para os membros de um grupo. @param list<string> $phones @return array<string, string> nome pela chave do telefone */
    public static function knownNames(string $connectionId, array $phones): array
    {
        $keys = [];
        foreach ($phones as $phone) {
            $keys[self::nameKey($connectionId, $phone)] = Numbers::key($phone);
        }
        $out = [];
        foreach ($keys === [] ? [] : Cache::many(array_map('strval', array_keys($keys))) as $key => $name) {
            if (is_string($name)) {
                $out[$keys[$key]] = $name;
            }
        }

        return $out;
    }

    public static function forgetName(string $connectionId, string $waId): void
    {
        Cache::forget(self::nameKey($connectionId, $waId));
    }

    private static function nameKey(string $connectionId, string $waId): string
    {
        return 'whatsapp:name:'.$connectionId.':'.Numbers::key($waId);
    }
}
