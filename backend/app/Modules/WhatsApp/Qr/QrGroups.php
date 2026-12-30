<?php

namespace App\Modules\WhatsApp\Qr;

use App\Core\Database\Db;
use App\Core\Jobs\JobsService;
use App\Models\WhatsAppConnection;
use App\Models\WhatsAppConversation;
use App\Models\WhatsAppGroup;
use App\Models\WhatsAppMessage;
use App\Modules\WhatsApp\ConversationStore;
use App\Modules\WhatsApp\InboundService;
use App\Modules\WhatsApp\Numbers;
use App\Modules\WhatsApp\WhatsAppAccess;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Log;

/**
 * Grupos do celular no Orvya: a cópia dos dados e dos membros, os avisos da conversa ("Ana adicionou Bruno") e quem recebeu e leu
 * cada mensagem. A cópia vem do próprio serviço, que já recebe tudo do celular, e os eventos a mantêm em dia.
 */
class QrGroups
{
    public const JOB = 'whatsapp.qr.groups';

    /** Aviso do grupo entre as mensagens. */
    public const NOTICE = 'notice';

    private const PER_PAGE = 50;

    private const MAX = 1000;

    public function __construct(private QrConnection $sessions, private ConversationStore $conversations, private WhatsAppAccess $access) {}

    // ---------------------------------------------------------------- cópia

    public static function schedule(JobsService $jobs, WhatsAppConnection $c, int $delayMs): void
    {
        if ($c->groupsEnabled) {
            $jobs->enqueue(self::JOB, ['id' => $c->id, '__tenantId' => $c->tenantId], ['delay' => $delayMs, 'attempts' => 4, 'backoff' => ['type' => 'exponential', 'delay' => 60000]]);
        }
    }

    /** Todos os grupos do número. Os que ainda não têm mensagem entram na lista pela data em que foram criados. */
    public function sync(string $connectionId): void
    {
        $c = WhatsAppConnection::query()->where('id', $connectionId)->where('mode', 'QR')->where('status', 'ACTIVE')->where('groupsEnabled', true)->first();
        if (! $c) {
            return;
        }
        $client = $this->sessions->client($c);
        $push = self::profileNames($client);
        $seen = [];
        for ($offset = 0; $offset < self::MAX; $offset += self::PER_PAGE) {
            $page = $client->groups(self::PER_PAGE, $offset);
            foreach ($page as $raw) {
                // A comunidade é só a pasta dos grupos dela: não tem conversa.
                if (($raw['IsParent'] ?? false) !== true && ($row = $this->store($c, $raw, $push))) {
                    $seen[] = $row->id;
                }
            }
            if (count($page) < self::PER_PAGE) {
                break;
            }
        }
        if ($seen !== []) {
            // Saiu enquanto o Orvya não estava ouvindo.
            WhatsAppGroup::query()->whereNull('leftAt')->whereNotIn('conversationId', $seen)->whereIn('conversationId', WhatsAppConversation::query()->where('connectionId', $c->id)->select('id'))
                ->update(['leftAt' => Carbon::now()]);
        }
        $this->access->changed($c);
    }

    /** Nome do perfil de quem o celular conhece, pelo endereço. @return array<string, string> */
    private static function profileNames(WahaClient $client): array
    {
        $out = [];
        for ($offset = 0; $offset < 10000; $offset += 500) {
            $page = $client->contacts(500, $offset);
            foreach ($page as $p) {
                $id = GroupPeople::id($p['id'] ?? null);
                if ($id !== null && is_string($p['pushname'] ?? null) && trim($p['pushname']) !== '') {
                    $out[$id] = mb_substr(trim($p['pushname']), 0, 120);
                }
            }
            if (count($page) < 500) {
                break;
            }
        }

        return $out;
    }

    /** Conversa do grupo, com os dados lidos do serviço quando ela é nova ou os dados estão vencidos. */
    public function ensure(WhatsAppConnection $c, WahaClient $client, string $chatId): ?WhatsAppConversation
    {
        $row = WhatsAppConversation::query()->where('connectionId', $c->id)->where('bsuid', $chatId)->first();
        if ($row && WhatsAppGroup::query()->where('conversationId', $row->id)->whereNotNull('syncedAt')->whereNull('leftAt')->exists()) {
            return $row;
        }
        // Depois de uma falha, as mensagens seguintes não esperam pela mesma leitura.
        $failed = 'whatsapp:qr:group-failed:'.$c->id.':'.$chatId;
        if ($row && Cache::has($failed)) {
            return $row;
        }
        try {
            return $this->store($c, $client->groupInfo($chatId)) ?? $row;
        } catch (WahaException $e) {
            Cache::put($failed, 1, 600);
            // A mensagem entra mesmo sem os dados do grupo, que são lidos de novo depois.
            Log::warning('[WhatsApp] Dados do grupo não lidos: '.$e->getMessage());

            return $row;
        }
    }

    /**
     * @param  array<string, mixed>  $raw  grupo como o serviço o descreve
     * @param  array<string, string>  $push  nome do perfil pelo endereço
     */
    public function store(WhatsAppConnection $c, array $raw, array $push = []): ?WhatsAppConversation
    {
        $chatId = GroupPeople::id($raw['JID'] ?? null);
        if ($chatId === null || ! str_ends_with($chatId, '@g.us')) {
            return null;
        }
        $people = [];
        foreach (array_filter((array) ($raw['Participants'] ?? []), 'is_array') as $p) {
            $id = GroupPeople::id($p['JID'] ?? null);
            if ($id === null || ! empty($p['Error'])) {
                continue;
            }
            $phone = QrMessage::phone(GroupPeople::id($p['PhoneNumber'] ?? null)) ?? QrMessage::phone($id);
            $people[] = array_filter([
                'id' => $id, 'phone' => $phone, 'role' => ($p['IsSuperAdmin'] ?? false) === true ? 'OWNER' : (($p['IsAdmin'] ?? false) === true ? 'ADMIN' : 'MEMBER'),
                'push' => $push[$id] ?? ($phone !== null ? $push[$phone.'@c.us'] ?? null : null),
            ], static fn ($v) => $v !== null);
        }
        $name = is_string($raw['Name'] ?? null) ? trim($raw['Name']) : '';
        $created = self::time($raw['GroupCreated'] ?? null);
        $contacts = GroupPeople::contactIds(array_column($people, 'phone'));

        return Db::tx(function () use ($c, $raw, $chatId, $people, $name, $created, $contacts) {
            $row = $this->conversations->resolve($c, null, $chatId, $name !== '' ? $name : null);
            $row->update(['chatId' => $chatId, 'isGroup' => true] + ($row->profileName === null ? ['profileName' => 'Grupo'] : []) + ($row->lastMessageAt === null ? ['lastMessageAt' => $created ?? Carbon::now()] : []));
            $known = WhatsAppGroup::query()->where('conversationId', $row->id)->lockForUpdate()->first();
            $names = array_column((array) ($known->participants ?? []), 'push', 'id');
            $people = array_map(static fn ($p) => $p + array_filter(['push' => $names[$p['id']] ?? null, 'contactId' => isset($p['phone']) ? $contacts[Numbers::key($p['phone'])] ?? null : null]), $people);
            $me = self::mine($c, $people);
            $data = [
                'description' => is_string($raw['Topic'] ?? null) && trim($raw['Topic']) !== '' ? mb_substr(trim($raw['Topic']), 0, 4000) : null,
                'ownerId' => GroupPeople::id($raw['OwnerPN'] ?? null) ?? GroupPeople::id($raw['OwnerJID'] ?? null), 'groupCreatedAt' => $created,
                'infoAdminsOnly' => ($raw['IsLocked'] ?? false) === true, 'messagesAdminsOnly' => ($raw['IsAnnounce'] ?? false) === true,
                'membersCanAdd' => ($raw['MemberAddMode'] ?? null) === 'all_member_add', 'membersCanShareHistory' => ($raw['MemberShareHistoryMode'] ?? null) === 'all_member_share',
                'approvalRequired' => ($raw['IsJoinApprovalRequired'] ?? false) === true,
                'participants' => $people, 'size' => count($people), 'myRole' => $me['role'] ?? 'MEMBER',
                'leftAt' => $me === null && self::complete($people) ? ($known->leftAt ?? Carbon::now()) : null, 'syncedAt' => Carbon::now(),
            ];
            $known ? $known->update($data) : WhatsAppGroup::query()->create($data + ['tenantId' => $c->tenantId, 'conversationId' => $row->id]);

            return $row;
        });
    }

    /** @param list<array<string, mixed>> $people @return array<string, mixed>|null */
    private static function mine(WhatsAppConnection $c, array $people): ?array
    {
        $key = Numbers::key(substr($c->phoneNumberId, 3));
        foreach ($people as $p) {
            if (! empty($p['phone']) && Numbers::key((string) $p['phone']) === $key) {
                return $p;
            }
        }

        return null;
    }

    /** Lista em que todos têm telefone: só com ela dá para dizer que o próprio número saiu. @param list<array<string, mixed>> $people */
    private static function complete(array $people): bool
    {
        return $people !== [] && count(array_filter(array_column($people, 'phone'))) === count($people);
    }

    private static function time(mixed $v): ?Carbon
    {
        // Sem data, o serviço manda o ano 1.
        return is_string($v) && preg_match('/^(19|2\d)\d{2}-/', $v) ? Carbon::parse($v)->utc() : null;
    }

    // ---------------------------------------------------------------- eventos

    /** @param array<string, mixed> $p */
    public function event(WhatsAppConnection $c, WahaClient $client, string $event, array $p): void
    {
        $raw = (array) ($p['_data'] ?? []);
        $chatId = GroupPeople::id($p['group']['id'] ?? $raw['JID'] ?? null);
        if (! $c->groupsEnabled || $chatId === null) {
            return;
        }
        $at = self::time($raw['Timestamp'] ?? null) ?? Carbon::createFromTimestampMsUTC((int) (is_numeric($p['timestamp'] ?? null) ? $p['timestamp'] : Carbon::now()->getTimestampMs()));
        $by = GroupPeople::id($raw['SenderPN'] ?? null) ?? GroupPeople::id($raw['Sender'] ?? null);
        if ($event === 'group.v2.join') {
            if ($row = $this->store($c, $raw)) {
                $this->notice($c, $row, ($raw['Type'] ?? null) === 'new' ? 'CREATED' : (($raw['Reason'] ?? null) === 'invite' ? 'JOINED' : 'ADDED'), $by, [], null, $at);
                $this->access->changed($c, $row->id);
            }

            return;
        }
        $row = $this->ensure($c, $client, $chatId);
        if (! $row) {
            return;
        }
        $event === 'group.v2.participants' ? $this->people($c, $client, $row, $p, $raw, $by, $at) : $this->changes($c, $row, $raw, $by, $at);
        $this->access->changed($c, $row->id);
    }

    /** @param array<string, mixed> $p @param array<string, mixed> $raw */
    private function people(WhatsAppConnection $c, WahaClient $client, WhatsAppConversation $row, array $p, array $raw, ?string $by, Carbon $at): void
    {
        $type = (string) ($p['type'] ?? '');
        $who = [];
        foreach (array_filter((array) ($p['participants'] ?? []), 'is_array') as $x) {
            if ($id = GroupPeople::id($x['id'] ?? null)) {
                $who[$id] = QrMessage::phone(GroupPeople::id($x['pn'] ?? null)) ?? QrMessage::phone($id) ?? QrMessage::phone($client->phoneOf($id));
            }
        }
        if ($who === [] || ! in_array($type, ['join', 'leave', 'promote', 'demote'], true)) {
            return;
        }
        $group = WhatsAppGroup::query()->where('conversationId', $row->id)->first();
        $self = $group ? GroupPeople::of($row, $group) : null;
        $byPhone = $by !== null ? $self?->member($by)['phone'] ?? QrMessage::phone($by) : null;
        // Quem sai por conta própria é também quem mandou o evento.
        $alone = $by === null || isset($who[$by]) || ($byPhone !== null && in_array($byPhone, $who, true));
        $contacts = GroupPeople::contactIds(array_values(array_filter($who)));
        $left = $type === 'leave' && self::mine($c, array_map(static fn ($phone) => ['phone' => $phone], array_values($who))) !== null;
        Db::tx(static function () use ($c, $row, $type, $who, $contacts, $at, $left) {
            $g = WhatsAppGroup::query()->where('conversationId', $row->id)->lockForUpdate()->first();
            if (! $g) {
                return;
            }
            $gone = static fn (array $m) => array_key_exists($m['id'], $who) || (! empty($m['phone']) && in_array($m['phone'], $who, true));
            $people = (array) $g->participants;
            if ($type === 'leave') {
                $people = array_values(array_filter($people, static fn ($m) => ! $gone($m)));
            } elseif ($type === 'join') {
                $people = array_values(array_filter($people, static fn ($m) => ! $gone($m)));
                foreach ($who as $id => $phone) {
                    $people[] = array_filter(['id' => $id, 'phone' => $phone, 'role' => 'MEMBER', 'contactId' => $phone !== null ? $contacts[Numbers::key($phone)] ?? null : null]);
                }
            } else {
                $people = array_map(static fn ($m) => $gone($m) && $m['role'] !== 'OWNER' ? ['role' => $type === 'promote' ? 'ADMIN' : 'MEMBER'] + $m : $m, $people);
            }
            $me = self::mine($c, $people);
            $g->update(['participants' => $people, 'size' => count($people), 'myRole' => $me['role'] ?? 'MEMBER', 'leftAt' => $left ? $at : ($me !== null ? null : $g->leftAt)]);
        });
        $this->notice($c, $row, match (true) {
            $type === 'join' => ($raw['JoinReason'] ?? null) === 'invite' ? 'JOINED' : ($alone ? 'JOINED' : 'ADDED'),
            $type === 'leave' => $alone ? 'LEFT' : 'REMOVED',
            $type === 'promote' => 'PROMOTED',
            default => 'DEMOTED',
        }, $alone ? null : $by, array_map(static fn ($id) => $who[$id] !== null ? $who[$id].'@c.us' : $id, array_keys($who)), null, $at);
    }

    /** @param array<string, mixed> $raw */
    private function changes(WhatsAppConnection $c, WhatsAppConversation $row, array $raw, ?string $by, Carbon $at): void
    {
        $patch = [];
        $notices = [];
        if (is_string($raw['Name']['Name'] ?? null) && trim($raw['Name']['Name']) !== '') {
            $name = mb_substr(trim($raw['Name']['Name']), 0, 200);
            WhatsAppConversation::query()->where('id', $row->id)->update(['profileName' => $name]);
            $notices[] = ['SUBJECT', $name];
        }
        if (is_array($raw['Topic'] ?? null)) {
            $text = ($raw['Topic']['TopicDeleted'] ?? false) === true ? '' : trim((string) ($raw['Topic']['Topic'] ?? ''));
            $patch['description'] = $text !== '' ? mb_substr($text, 0, 4000) : null;
            $notices[] = [$text !== '' ? 'DESCRIPTION' : 'DESCRIPTION_REMOVED', null];
        }
        foreach ([['Locked', 'IsLocked', 'infoAdminsOnly', 'INFO'], ['Announce', 'IsAnnounce', 'messagesAdminsOnly', 'MESSAGES'], ['MembershipApprovalMode', 'IsJoinApprovalRequired', 'approvalRequired', 'APPROVAL']] as [$part, $field, $column, $kind]) {
            if (is_bool($raw[$part][$field] ?? null)) {
                $patch[$column] = $raw[$part][$field];
                $notices[] = [$kind.($raw[$part][$field] ? '_ON' : '_OFF'), null];
            }
        }
        if (is_string($raw['NewInviteLink'] ?? null) && $raw['NewInviteLink'] !== '') {
            $notices[] = ['LINK', null];
        }
        if ($patch !== []) {
            WhatsAppGroup::query()->where('conversationId', $row->id)->update($patch);
        }
        foreach ($notices as [$kind, $value]) {
            $this->notice($c, $row, $kind, $by, [], $value, $at);
        }
    }

    /**
     * Aviso no meio da conversa. Não conta como não lido, não avisa ninguém e não muda a prévia da lista.
     *
     * @param  list<string>  $who
     */
    private function notice(WhatsAppConnection $c, WhatsAppConversation $row, string $kind, ?string $by, array $who, ?string $value, Carbon $at): void
    {
        // O evento repetido não vira outro aviso.
        $wamid = $c->id.':aviso-'.sha1(implode('|', [$row->id, $kind, $by, implode(',', $who), $value, $at->getTimestamp()]));
        if (WhatsAppMessage::query()->where('wamid', $wamid)->exists()) {
            return;
        }
        WhatsAppMessage::query()->create([
            'tenantId' => $c->tenantId, 'conversationId' => $row->id, 'wamid' => $wamid, 'direction' => 'NONE', 'origin' => 'SYSTEM', 'type' => self::NOTICE, 'status' => 'RECEIVED',
            'payload' => array_filter(['kind' => $kind, 'by' => $by, 'who' => $who, 'value' => $value]), 'sentAt' => $at,
        ]);
    }

    /** O aviso como o WhatsApp o escreve. @param array<string, mixed> $payload */
    public static function noticeText(array $payload, GroupPeople $people): string
    {
        $by = isset($payload['by']) ? $people->who((string) $payload['by']) : null;
        $list = array_map(static fn ($id) => $people->who((string) $id), array_values((array) ($payload['who'] ?? [])));
        $me = count($list) === 1 && $list[0]['me'];
        $names = array_map(static fn ($w) => $w['me'] ? 'você' : $w['name'], $list);
        $last = array_pop($names);
        $who = $names === [] ? (string) $last : implode(', ', $names).' e '.$last;
        $many = count($list) > 1;
        $author = $by['name'] ?? 'Um administrador';
        $value = (string) ($payload['value'] ?? '');

        return match ($payload['kind'] ?? null) {
            'CREATED' => "$author criou este grupo",
            'ADDED' => $list === [] ? ($by ? "$author adicionou você" : 'Você foi adicionado ao grupo') : "$author adicionou $who",
            'JOINED' => $list === [] || $me ? 'Você entrou no grupo' : ucfirst($who).($many ? ' entraram' : ' entrou').' no grupo',
            'LEFT' => $me ? 'Você saiu do grupo' : ucfirst($who).($many ? ' saíram' : ' saiu'),
            'REMOVED' => "$author removeu $who",
            'PROMOTED' => $me ? 'Agora você é administrador do grupo' : ucfirst($who).($many ? ' agora são administradores' : ' agora é administrador').' do grupo',
            'DEMOTED' => $me ? 'Você não é mais administrador do grupo' : ucfirst($who).($many ? ' não são mais administradores' : ' não é mais administrador').' do grupo',
            'SUBJECT' => "$author mudou o nome do grupo para “{$value}”",
            'DESCRIPTION' => "$author mudou a descrição do grupo",
            'DESCRIPTION_REMOVED' => "$author apagou a descrição do grupo",
            'INFO_ON' => "$author permitiu que só administradores editem os dados do grupo",
            'INFO_OFF' => "$author permitiu que todos os membros editem os dados do grupo",
            'MESSAGES_ON' => "$author permitiu que só administradores enviem mensagens",
            'MESSAGES_OFF' => "$author permitiu que todos os membros enviem mensagens",
            'APPROVAL_ON' => "$author ativou a aprovação de novos membros",
            'APPROVAL_OFF' => "$author desativou a aprovação de novos membros",
            'LINK' => "$author redefiniu o link de convite do grupo",
            default => 'Os dados do grupo mudaram',
        };
    }

    // ---------------------------------------------------------------- quem recebeu e leu

    /**
     * Em grupo, a confirmação vem de cada pessoa. Como no WhatsApp, a mensagem só passa a entregue ou lida quando todos
     * receberam ou leram.
     *
     * @return bool a mensagem existe
     */
    public function receipt(WhatsAppConnection $c, InboundService $inbound, string $wamid, string $participant, bool $read, Carbon $at): bool
    {
        $status = Db::tx(static function () use ($wamid, $participant, $read, $at) {
            $m = WhatsAppMessage::query()->where('wamid', $wamid)->lockForUpdate()->first(['id', 'conversationId', 'receipts', 'direction']);
            if (! $m) {
                return null;
            }
            if ($m->direction !== 'OUT') {
                return '';
            }
            $all = (array) $m->receipts;
            $one = (array) ($all[$participant] ?? []);
            // Quem leu também recebeu, mesmo que a confirmação da entrega não tenha vindo.
            $one += ['d' => $at->getTimestamp()] + ($read ? ['r' => $at->getTimestamp()] : []);
            $all[$participant] = $one;
            $m->update(['receipts' => $all]);
            $others = (int) WhatsAppGroup::query()->where('conversationId', $m->conversationId)->value('size') - 1;

            return match (true) {
                $others < 1 => 'sent',
                count(array_filter($all, static fn ($x) => isset($x['r']))) >= $others => 'read',
                count($all) >= $others => 'delivered',
                default => 'sent',
            };
        });
        if ($status) {
            $inbound->status($c, ['id' => $wamid, 'status' => $status], quiet: true);
        }

        return $status !== null;
    }
}
