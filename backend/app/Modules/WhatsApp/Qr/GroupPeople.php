<?php

namespace App\Modules\WhatsApp\Qr;

use App\Core\Database\Db;
use App\Models\Contact;
use App\Models\WhatsAppConnection;
use App\Models\WhatsAppConversation;
use App\Models\WhatsAppGroup;
use App\Models\WhatsAppMessage;
use App\Modules\WhatsApp\ConversationStore;
use App\Modules\WhatsApp\Numbers;

/**
 * Nomes de quem está num grupo, como o WhatsApp mostra: o do cadastro do escritório, o da agenda do celular ou, para quem não
 * está em nenhum dos dois, o do perfil com "~" e o telefone ao lado. O WhatsApp identifica cada pessoa ora pelo telefone, ora
 * por um código (`…@lid`): os membros guardados ligam um ao outro.
 */
final class GroupPeople
{
    public const ME = 'Você';

    /** @var array<string, array<string, mixed>> membros pelo endereço */
    private array $byId = [];

    /** @var array<string, array<string, mixed>> membros pela chave do telefone */
    private array $byPhone = [];

    /** @var array<string, string> nome do cadastro pelo id do contato */
    private array $contacts = [];

    /** @var array<string, string> nome da agenda pela chave do telefone */
    private array $agenda = [];

    /** @var array<string, string>|null nome do perfil de quem escreveu, pelo endereço */
    private ?array $wrote = null;

    private function __construct(private string $connectionId, private string $conversationId, private ?string $myKey) {}

    public static function of(WhatsAppConversation $c, ?WhatsAppGroup $group = null): self
    {
        $own = (string) WhatsAppConnection::query()->where('id', $c->connectionId)->value('phoneNumberId');
        $me = str_starts_with($own, 'qr:') ? Numbers::digits(substr($own, 3)) : null;
        $self = new self($c->connectionId, $c->id, $me !== null ? Numbers::key($me) : null);
        $group ??= WhatsAppGroup::query()->where('conversationId', $c->id)->first();
        $members = (array) ($group->participants ?? []);
        foreach ($members as $p) {
            $self->byId[(string) $p['id']] = $p;
            if (! empty($p['phone'])) {
                $self->byPhone[Numbers::key((string) $p['phone'])] = $p;
            }
        }
        $ids = array_values(array_unique(array_filter(array_column($members, 'contactId'))));
        $self->contacts = $ids === [] ? [] : Contact::query()->whereIn('id', $ids)->whereNull('deletedAt')->pluck('name', 'id')->all();
        // Membro sem nome na agenda fica com o texto vazio, para não ser procurado de novo, um a um.
        $self->agenda = ConversationStore::knownNames($c->connectionId, array_values(array_filter(array_column($members, 'phone')))) + array_fill_keys(array_keys($self->byPhone), '');

        return $self;
    }

    /** Endereço sem o aparelho e no formato do serviço: o que se compara. */
    public static function id(mixed $jid): ?string
    {
        return is_string($jid) && str_contains($jid, '@') ? (string) preg_replace(['/:\d+@/', '/@s\.whatsapp\.net$/D'], ['@', '@c.us'], $jid) : null;
    }

    /** @return array<string, mixed>|null */
    public function member(?string $jid, ?string $phone = null): ?array
    {
        $id = self::id($jid);
        $phone ??= QrMessage::phone($id);

        return $this->byId[$id ?? ''] ?? ($phone !== null ? $this->byPhone[Numbers::key($phone)] ?? null : null);
    }

    public function isMe(?string $jid, ?string $phone = null): bool
    {
        $phone ??= $this->member($jid)['phone'] ?? QrMessage::phone(self::id($jid));

        return $this->myKey !== null && $phone !== null && Numbers::key((string) $phone) === $this->myKey;
    }

    /**
     * `phone` só vem para quem não está salvo: com o nome do cadastro ou da agenda, o WhatsApp não mostra o número.
     *
     * @return array{id: string, name: string, phone: ?string, saved: bool, me: bool, contactId: ?string}
     */
    public function who(?string $jid, ?string $phone = null, ?string $push = null): array
    {
        $member = $this->member($jid, $phone);
        $phone = $member['phone'] ?? $phone ?? QrMessage::phone(self::id($jid));
        $id = (string) ($member['id'] ?? self::id($jid) ?? '');
        $contactId = isset($member['contactId'], $this->contacts[$member['contactId']]) ? (string) $member['contactId'] : null;
        $out = static fn (string $name, bool $saved, bool $me = false) => ['id' => $id, 'name' => $name, 'phone' => $saved ? null : Numbers::display($phone), 'saved' => $saved, 'me' => $me, 'contactId' => $contactId];
        if ($this->isMe($jid, $phone)) {
            return $out(self::ME, true, true);
        }
        $saved = $contactId !== null ? $this->contacts[$contactId] : ($phone !== null ? $this->agendaName((string) $phone) : null);
        if ($saved !== null) {
            return $out($saved, true);
        }
        $push = trim((string) ($push ?? $member['push'] ?? $this->wrote($id) ?? ''));
        // O telefone já faz as vezes do nome: não se repete ao lado.
        if ($push === '' || preg_match('/^[\d\s()+-]+$/D', $push)) {
            return ['phone' => null] + $out(Numbers::display($phone) ?? 'Participante', false);
        }

        return $out('~'.mb_substr($push, 0, 120), false);
    }

    private function agendaName(string $phone): ?string
    {
        // Quem já saiu do grupo não está entre os membros lidos de uma vez.
        $key = Numbers::key($phone);
        $this->agenda[$key] ??= ConversationStore::knownName($this->connectionId, $phone) ?? '';

        return $this->agenda[$key] !== '' ? $this->agenda[$key] : null;
    }

    private function wrote(string $id): ?string
    {
        $this->wrote ??= WhatsAppMessage::query()->where('conversationId', $this->conversationId)->whereNotNull('authorId')->whereNotNull('authorName')
            ->selectRaw('DISTINCT ON ("authorId") "authorId", "authorName"')->orderBy('authorId')->orderByDesc('sentAt')->pluck('authorName', 'authorId')
            ->mapWithKeys(static fn ($name, $jid) => [(string) self::id($jid) => (string) $name])->all();

        return $this->wrote[$id] ?? null;
    }

    // ---------------------------------------------------------------- menções

    /**
     * Troca o endereço de cada pessoa marcada pelo nome. O WhatsApp manda `@5511…` no texto e a lista de quem foi marcado.
     *
     * @param  array<string, mixed>|null  $payload
     * @return array{0: ?string, 1: list<string>, 2: bool} texto, o que aparece em destaque e se o escritório foi marcado
     */
    public function mentions(?string $body, ?array $payload): array
    {
        $ids = array_values(array_filter((array) ($payload['mentions'] ?? []), 'is_string'));
        if ($body === null || ($ids === [] && empty($payload['mentionAll']))) {
            return [$body, [], false];
        }
        $names = [];
        $me = false;
        foreach ($ids as $jid) {
            $digits = strstr((string) self::id($jid), '@', true);
            $who = $this->who($jid);
            $me = $me || $who['me'];
            if ($digits !== false && $digits !== '' && str_contains($body, '@'.$digits)) {
                $names['@'.$digits] = '@'.$who['name'];
            }
        }
        $body = strtr($body, $names);
        if (! empty($payload['mentionAll'])) {
            $body = preg_replace(self::whole(['@all']), '@todos', $body, -1, $everyone) ?? $body;
            if ($everyone > 0) {
                $names['@all'] = '@todos';
                $me = true;
            }
        }

        return [$body, array_values(array_unique($names)), $me];
    }

    /**
     * O caminho de volta: o texto escrito com `@Nome` vai para o WhatsApp com o endereço de cada pessoa.
     *
     * @param  list<array{id: string, name: string}>  $mentions
     * @return array{0: string, 1: array<string, mixed>} texto e o que se guarda em `payload`
     */
    public function encode(string $body, array $mentions): array
    {
        $ids = [];
        $swap = [];
        foreach ($mentions as $m) {
            $token = '@'.trim($m['name']);
            if ($token === '@' || isset($swap[$token]) || ! str_contains($body, $token)) {
                continue;
            }
            $ids[$token] = $m['id'] === 'all' ? 'all' : (string) ($this->member($m['id'])['id'] ?? '');
            // Quem não está mais no grupo fica no texto como foi escrito.
            $swap[$token] = $ids[$token] === '' ? $token : '@'.explode('@', $ids[$token])[0];
        }
        if ($swap === []) {
            return [$body, []];
        }
        $found = [];
        $text = preg_replace_callback(self::whole(array_keys($swap)), static function (array $hit) use ($swap, &$found): string {
            $found[$hit[0]] = true;

            return $swap[$hit[0]];
        }, $body) ?? $body;
        $marked = array_values(array_unique(array_filter(array_intersect_key($ids, $found))));

        return [$text, array_filter(['mentions' => array_values(array_diff($marked, ['all'])), 'mentionAll' => in_array('all', $marked, true)])];
    }

    /**
     * As marcações só como palavra inteira e a mais comprida antes, como nas telas: "@Ana Maria" não marca também a Ana, e a "@" de
     * um e-mail ou o nome que apenas começa igual não marcam ninguém.
     *
     * @param  list<string>  $tokens
     */
    private static function whole(array $tokens): string
    {
        usort($tokens, static fn ($a, $b) => strlen($b) <=> strlen($a));

        return '/(?<![\p{L}\p{N}])(?:'.implode('|', array_map(static fn ($t) => preg_quote($t, '/'), $tokens)).')(?![\p{L}\p{N}])/u';
    }

    // ---------------------------------------------------------------- cadastro

    /**
     * Contato do escritório de cada telefone. Dois contatos com o mesmo número não valem: não se sabe quem é.
     *
     * @param  list<string>  $phones
     * @return array<string, string> id do contato pela chave do telefone
     */
    public static function contactIds(array $phones): array
    {
        $keys = array_flip(array_map(Numbers::key(...), $phones));
        if ($keys === []) {
            return [];
        }
        $rows = Contact::query()->whereNull('deletedAt')
            ->whereRaw('EXISTS (SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(phones) = \'array\' THEN phones ELSE \'[]\'::jsonb END) p WHERE right(regexp_replace(coalesce(p->>\'number\', \'\'), \'\D\', \'\', \'g\'), 8) = ANY(?::text[]))',
                [Db::arrayParam(array_values(array_unique(array_map(static fn ($p) => substr((string) $p, -8), $phones))))])
            ->get(['id', 'phones']);
        $found = [];
        foreach ($rows as $r) {
            foreach ((array) $r->phones as $p) {
                $digits = Numbers::fromContact(is_array($p) ? (string) ($p['number'] ?? '') : '');
                $key = $digits !== null ? Numbers::key($digits) : null;
                if ($key !== null && isset($keys[$key])) {
                    $found[$key][$r->id] = true;
                }
            }
        }

        return array_map(static fn ($ids) => (string) array_key_first($ids), array_filter($found, static fn ($ids) => count($ids) === 1));
    }
}
