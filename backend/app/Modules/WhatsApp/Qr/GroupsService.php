<?php

namespace App\Modules\WhatsApp\Qr;

use App\Core\Context\Ctx;
use App\Core\Database\Db;
use App\Core\Errors\AppError;
use App\Core\Errors\Errors;
use App\Core\Services\AuditService;
use App\Core\Services\RateLimitService;
use App\Core\Services\StorageService;
use App\Core\Support\RequestIntent;
use App\Models\WhatsAppConnection;
use App\Models\WhatsAppConversation;
use App\Models\WhatsAppGroup;
use App\Models\WhatsAppMessage;
use App\Modules\WhatsApp\Numbers;
use App\Modules\WhatsApp\WhatsAppAccess;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Log;

/**
 * "Dados do grupo" e o que se faz nele, como no WhatsApp: criar, mudar nome, descrição, foto e permissões, pôr e tirar pessoas,
 * administradores, link de convite, pedidos para entrar e sair. Só nos números por QR Code: a API oficial não tem grupos.
 */
class GroupsService
{
    /** Pessoas por vez, ao criar ou adicionar. */
    public const MAX_PEOPLE = 30;

    /** Os eventos mantêm a cópia em dia; ao abrir os dados do grupo, ela é conferida se passou deste tempo. */
    private const FRESH_MINUTES = 10;

    /** A resposta aos pedidos para entrar vale por este tempo: a tela aberta pergunta de novo a cada mensagem do grupo. */
    private const REQUESTS_SECONDS = 180;

    private const PHOTO_SIDE = 640;

    /** Recibo do pedido que já criou o grupo. */
    private const CREATED = 'whatsapp.group.create';

    private const UNCONFIRMED = 'O WhatsApp não confirmou a criação do grupo. Confira no celular antes de criar outro.';

    private const SETTINGS = [
        'infoAdminsOnly' => 'info-admin-only', 'messagesAdminsOnly' => 'messages-admin-only', 'membersCanAdd' => 'member-add-mode',
        'membersCanShareHistory' => 'member-share-history-mode', 'approvalRequired' => 'membership-approval',
    ];

    public function __construct(
        private WhatsAppAccess $access,
        private QrConnection $sessions,
        private QrGroups $groups,
        private StorageService $storage,
        private RateLimitService $rate,
        private AuditService $audit,
    ) {}

    // ---------------------------------------------------------------- leitura

    /** @return array<string, mixed> */
    public function get(string $id, bool $refresh = false): array
    {
        $row = $this->open($id);
        $group = WhatsAppGroup::query()->where('conversationId', $row->id)->first();
        if ($refresh || ! $group?->syncedAt || $group->syncedAt->lt(Carbon::now()->subMinutes(self::FRESH_MINUTES))) {
            $group = $this->reload($row) ?? $group;
        }
        if (! $group) {
            throw Errors::rule('WHATSAPP_GROUP_UNAVAILABLE', 'Os dados deste grupo ainda não chegaram do WhatsApp. Tente de novo em instantes.');
        }
        $row->refresh();
        $people = GroupPeople::of($row, $group);
        $members = array_map(static fn ($p) => $people->who((string) $p['id'], $p['phone'] ?? null, $p['push'] ?? null) + ['role' => $p['role'], 'number' => $p['phone'] ?? null], (array) $group->participants);
        // Como no WhatsApp: a própria pessoa, os administradores e depois todos, pelo nome.
        usort($members, static fn ($a, $b) => [! $a['me'], $a['role'] === 'MEMBER', ! $a['saved']] <=> [! $b['me'], $b['role'] === 'MEMBER', ! $b['saved']] ?: strnatcasecmp($a['name'], $b['name']));
        $admin = self::isAdmin($group);
        $in = $group->leftAt === null;

        return [
            'id' => $row->id, 'subject' => $row->profileName, 'description' => $group->description, 'photoAt' => $row->photoKey !== null ? $row->photoAt?->toIso8601String() : null,
            'createdAt' => $group->groupCreatedAt?->toIso8601String(), 'createdBy' => $group->ownerId !== null ? $people->who($group->ownerId)['name'] : null,
            'size' => $group->size, 'left' => ! $in, 'admin' => $admin,
            'can' => ['edit' => $in && ($admin || ! $group->infoAdminsOnly), 'send' => $in && ($admin || ! $group->messagesAdminsOnly), 'add' => $in && ($admin || $group->membersCanAdd), 'manage' => $in && $admin],
            'settings' => array_map(static fn ($k) => $group->{$k}, array_combine(array_keys(self::SETTINGS), array_keys(self::SETTINGS))),
            'participants' => $members,
        ];
    }

    /** Resumo para o topo da conversa e a lista. @param ?GroupPeople $people só na conversa aberta: traz os nomes @return array<string, mixed> */
    public static function summary(WhatsAppGroup $g, ?GroupPeople $people = null): array
    {
        $names = null;
        if ($people) {
            $all = array_map(static fn ($p) => $people->who((string) $p['id'], $p['phone'] ?? null, $p['push'] ?? null), array_slice((array) $g->participants, 0, 60));
            usort($all, static fn ($a, $b) => [$a['me'], ! $a['saved']] <=> [$b['me'], ! $b['saved']] ?: strnatcasecmp($a['name'], $b['name']));
            $names = implode(', ', array_column($all, 'name'));
        }

        return ['size' => $g->size, 'left' => $g->leftAt !== null, 'admin' => self::isAdmin($g), 'canSend' => $g->leftAt === null && (self::isAdmin($g) || ! $g->messagesAdminsOnly)] + ($names !== null ? ['members' => $names] : []);
    }

    private static function isAdmin(WhatsAppGroup $g): bool
    {
        return in_array($g->myRole, ['OWNER', 'ADMIN'], true);
    }

    public static function assertCanSend(WhatsAppConversation $c): void
    {
        $g = WhatsAppGroup::query()->where('conversationId', $c->id)->first(['id', 'leftAt', 'myRole', 'messagesAdminsOnly']);
        if ($g?->leftAt !== null) {
            throw Errors::rule('WHATSAPP_GROUP_LEFT', 'O número do escritório não faz mais parte deste grupo.');
        }
        if ($g && $g->messagesAdminsOnly && ! self::isAdmin($g)) {
            throw Errors::rule('WHATSAPP_GROUP_ADMINS_ONLY', 'Só administradores podem enviar mensagens neste grupo.');
        }
    }

    /** "Dados da mensagem": quem leu e quem recebeu. @return array{read: list<array<string, mixed>>, delivered: list<array<string, mixed>>, pending: int} */
    public function receipts(string $messageId): array
    {
        $m = WhatsAppMessage::query()->where('id', $messageId)->where('direction', 'OUT')->first() ?? throw Errors::notFound('Mensagem não encontrada.');
        $row = $this->open($m->conversationId);
        $group = WhatsAppGroup::query()->where('conversationId', $row->id)->first();
        $people = GroupPeople::of($row, $group);
        $out = ['read' => [], 'delivered' => []];
        foreach ((array) $m->receipts as $jid => $r) {
            $who = $people->who((string) $jid);
            if ($who['me']) {
                continue;
            }
            $read = isset($r['r']);
            $out[$read ? 'read' : 'delivered'][] = ['id' => $who['id'], 'name' => $who['name'], 'phone' => $who['phone'], 'at' => Carbon::createFromTimestampUTC((int) ($r['r'] ?? $r['d'] ?? 0))->toIso8601String()];
        }
        foreach ($out as &$list) {
            usort($list, static fn ($a, $b) => $b['at'] <=> $a['at']);
        }

        return $out + ['pending' => max(0, (int) $group?->size - 1 - count($out['read']) - count($out['delivered']))];
    }

    // ---------------------------------------------------------------- dados do grupo

    /** @param array<string, mixed> $b @return array<string, mixed> */
    public function update(string $id, array $b): array
    {
        [$row, $group, $c] = $this->member($id);
        $edits = array_intersect_key($b, ['subject' => 1, 'description' => 1]);
        $settings = array_intersect_key($b, self::SETTINGS);
        if ($edits !== [] && $group->infoAdminsOnly) {
            self::assertAdmin($group);
        }
        if ($settings !== []) {
            self::assertAdmin($group);
        }
        $this->call($c, function (WahaClient $client) use ($row, $group, $edits, $settings) {
            foreach ($edits as $field => $value) {
                $client->setGroupText((string) $row->chatId, $field, (string) $value);
                $field === 'subject' ? $row->update(['profileName' => $value]) : $group->update(['description' => $value !== '' ? $value : null]);
            }
            foreach ($settings as $field => $value) {
                $client->setGroupSetting((string) $row->chatId, self::SETTINGS[$field], $value);
                $group->update([$field => $value]);
            }
        });
        $this->done('update', $row, $c, $edits + $settings);

        return $this->get($id);
    }

    /** Foto nova, ou nenhuma. O WhatsApp só aceita JPEG quadrado. @return array<string, mixed> */
    public function photo(string $id, ?string $bytes): array
    {
        [$row, $group, $c] = $this->member($id);
        if ($group->infoAdminsOnly) {
            self::assertAdmin($group);
        }
        $jpeg = $bytes !== null ? self::square($bytes) : null;
        $this->call($c, fn (WahaClient $client) => $client->setGroupPhoto((string) $row->chatId, $jpeg));
        $old = $row->photoKey;
        $key = null;
        if ($jpeg !== null) {
            $key = $this->storage->key($row->tenantId, 'whatsapp/'.$row->id, 'perfil.jpg');
            $this->storage->put($key, $jpeg, 'image/jpeg');
        }
        $row->update(['photoKey' => $key, 'photoAt' => Carbon::now()]);
        if ($old) {
            $this->storage->remove($old);
        }
        $this->done('photo', $row, $c, ['removed' => $jpeg === null]);

        return $this->get($id);
    }

    private static function square(string $bytes): string
    {
        $size = @getimagesizefromstring($bytes);
        // Uma foto pequena no disco pode ocupar gigabytes aberta.
        $image = $size && $size[0] * $size[1] <= 50_000_000 ? @imagecreatefromstring($bytes) : false;
        if (! $image) {
            throw Errors::field('file', 'Envie uma foto em JPG ou PNG.');
        }
        $side = min(imagesx($image), imagesy($image));
        $out = imagecreatetruecolor(self::PHOTO_SIDE, self::PHOTO_SIDE);
        // Fundo branco para o PNG transparente.
        imagefill($out, 0, 0, (int) imagecolorallocate($out, 255, 255, 255));
        imagecopyresampled($out, $image, 0, 0, intdiv(imagesx($image) - $side, 2), intdiv(imagesy($image) - $side, 2), self::PHOTO_SIDE, self::PHOTO_SIDE, $side, $side);
        ob_start();
        imagejpeg($out, null, 85);

        return (string) ob_get_clean();
    }

    // ---------------------------------------------------------------- pessoas

    /**
     * `$key` identifica o pedido (cabeçalho Idempotency-Key): repetido depois de uma resposta perdida, devolve o grupo já criado.
     * Sem ela (aplicativos antigos), cada chamada cria um.
     *
     * @param  array{connectionId: string, subject: string, phones: list<string>}  $b
     * @return string id da conversa
     */
    public function create(array $b, ?string $key = null): string
    {
        $c = $this->access->connection($b['connectionId']);
        if ($c->mode !== 'QR') {
            throw Errors::field('connectionId', 'Os grupos só funcionam nos números conectados por QR Code.');
        }
        if (! $c->groupsEnabled) {
            throw Errors::rule('WHATSAPP_GROUPS_OFF', 'Os grupos estão desligados neste número. Um administrador pode ligá-los em Configurações › Integrações › WhatsApp.');
        }
        if ($key === null || $key === '') {
            return $this->createOn($c, $b);
        }
        // Uma criação por vez para o mesmo pedido: a repetição que chega no meio dela não cria outro grupo.
        $id = Cache::lock('whatsapp:qr:group:'.Ctx::tenantId().':'.hash('sha256', Ctx::userId().':'.$key), 300)->get(function () use ($c, $b, $key) {
            $done = Db::tx(static fn () => RequestIntent::find($key, self::CREATED, $b));
            if ($done) {
                return $done['ids'][0];
            }
            $id = $this->createOn($c, $b);
            Db::tx(static fn () => RequestIntent::accept($key, self::CREATED, $b, static fn () => [$id]));

            return $id;
        });
        if (! $id) {
            throw Errors::conflict('WHATSAPP_GROUP_IN_PROGRESS', 'O grupo já está sendo criado. Aguarde alguns segundos e tente de novo.');
        }

        return $id;
    }

    /** @param array{connectionId: string, subject: string, phones: list<string>} $b @return string id da conversa */
    private function createOn(WhatsAppConnection $c, array $b): string
    {
        // Criar grupos em série é sinal de disparo.
        $this->rate->hit('whatsapp:group:create:'.$c->id, 10, 3600);
        $row = $this->call($c, function (WahaClient $client) use ($c, $b) {
            [$ids, $failed] = $this->find($client, $b['phones']);
            if ($ids === []) {
                throw Errors::field('phones', $failed === [] ? 'Escolha pelo menos uma pessoa.' : 'Nenhum destes telefones tem WhatsApp.');
            }

            return $this->groups->store($c, $client->createGroup($b['subject'], array_values($ids)));
        }) ?? throw Errors::rule('WHATSAPP_QR_FAILED', self::UNCONFIRMED);
        // A pessoa que criou abre o grupo no topo da lista.
        $row->update(['assignedToId' => $row->assignedToId ?? Ctx::userId(), 'lastMessageAt' => Carbon::now()]);
        $this->done('create', $row, $c, ['subject' => $b['subject'], 'people' => count($b['phones'])]);

        return $row->id;
    }

    /** @param list<string> $phones @return array{group: array<string, mixed>, failed: list<array{phone: string, reason: string}>} */
    public function add(string $id, array $phones): array
    {
        [$row, $group, $c] = $this->member($id);
        if (! $group->membersCanAdd) {
            self::assertAdmin($group);
        }
        $this->rate->hit('whatsapp:group:add:'.$c->id, 20, 3600);
        $failed = $this->call($c, function (WahaClient $client) use ($row, $phones) {
            [$ids, $failed] = $this->find($client, $phones);
            if ($ids === []) {
                return $failed;
            }
            $byId = array_flip($ids);
            foreach ($client->changeGroupPeople((string) $row->chatId, 'participants/add', array_values($ids)) as $r) {
                if (empty($r['Error'])) {
                    continue;
                }
                $phone = QrMessage::phone(GroupPeople::id($r['PhoneNumber'] ?? null)) ?? $byId[GroupPeople::id($r['JID'] ?? null) ?? ''] ?? null;
                $failed[] = ['phone' => Numbers::display($phone !== null ? (string) $phone : null) ?? 'Uma das pessoas', 'reason' => match ((int) $r['Error']) {
                    403 => 'só entra no grupo pelo link de convite',
                    408 => 'saiu do grupo há pouco e só pode voltar pelo link de convite',
                    409 => 'já está no grupo',
                    default => 'não pôde ser adicionado',
                }];
            }

            return $failed;
        });
        $this->reload($row);
        $this->done('add', $row, $c, ['people' => count($phones), 'failed' => count($failed)]);

        return ['group' => $this->get($id), 'failed' => $failed];
    }

    /** Endereço de cada telefone no WhatsApp. @param list<string> $phones @return array{0: array<string, string>, 1: list<array{phone: string, reason: string}>} */
    private function find(WahaClient $client, array $phones): array
    {
        $ids = [];
        $failed = [];
        foreach (array_unique($phones) as $phone) {
            $digits = Numbers::fromContact($phone);
            $found = $digits !== null ? $client->find($digits) : null;
            if ($found) {
                $ids[(string) $digits] = $found['chatId'];
            } else {
                $failed[] = ['phone' => Numbers::display($digits) ?? $phone, 'reason' => 'não tem WhatsApp'];
            }
        }

        return [$ids, $failed];
    }

    /** @param 'remove'|'promote'|'demote' $action @return array<string, mixed> */
    public function person(string $id, string $participantId, string $action): array
    {
        [$row, $group, $c] = $this->member($id);
        self::assertAdmin($group);
        $person = GroupPeople::of($row, $group)->member($participantId) ?? throw Errors::notFound('Esta pessoa não está mais no grupo.');
        if ($person['role'] === 'OWNER' && $action !== 'promote') {
            throw Errors::rule('WHATSAPP_GROUP_OWNER', 'Quem criou o grupo não pode ser removido nem deixar de ser administrador.');
        }
        $result = $this->call($c, fn (WahaClient $client) => $client->changeGroupPeople((string) $row->chatId, ['remove' => 'participants/remove', 'promote' => 'admin/promote', 'demote' => 'admin/demote'][$action], [(string) $person['id']]));
        if (! empty($result[0]['Error'])) {
            throw Errors::rule('WHATSAPP_QR_FAILED', 'O WhatsApp não aceitou a mudança. Tente de novo em instantes.');
        }
        $this->reload($row);
        $this->done($action, $row, $c, ['participantId' => $person['id']]);

        return $this->get($id);
    }

    /** @return list<array<string, mixed>> */
    public function requests(string $id): array
    {
        [$row, $group, $c] = $this->member($id);
        // Sem a aprovação de novos membros não há pedidos, e cada consulta vai ao WhatsApp.
        if (! self::isAdmin($group) || ! $group->approvalRequired) {
            return [];
        }
        $found = Cache::remember(self::requestsKey($row), self::REQUESTS_SECONDS, fn () => $this->call($c, static function (WahaClient $client) use ($row) {
            $out = [];
            foreach ($client->joinRequests((string) $row->chatId) as $r) {
                $jid = GroupPeople::id($r['requesterId'] ?? null);
                if ($jid !== null) {
                    $phone = QrMessage::phone(GroupPeople::id($r['requesterPn'] ?? null)) ?? QrMessage::phone($jid) ?? QrMessage::phone($client->phoneOf($jid));
                    $out[] = ['id' => $jid, 'phone' => $phone, 'at' => (int) ($r['timestamp'] ?? 0)];
                }
            }

            return $out;
        }));
        if ($found === []) {
            return [];
        }
        $people = GroupPeople::of($row, $group);

        return array_map(static function (array $r) use ($people) {
            $who = $people->who($r['id'], $r['phone']);

            return ['id' => $r['id'], 'name' => $who['name'], 'phone' => $who['phone'], 'at' => $r['at'] > 0 ? Carbon::createFromTimestampUTC($r['at'])->toIso8601String() : null];
        }, $found);
    }

    private static function requestsKey(WhatsAppConversation $row): string
    {
        return 'whatsapp:group:requests:'.$row->id;
    }

    /** @return list<array<string, mixed>> */
    public function answer(string $id, string $participantId, bool $approve): array
    {
        [$row, $group, $c] = $this->member($id);
        self::assertAdmin($group);
        try {
            $this->call($c, fn (WahaClient $client) => $client->answerJoinRequest((string) $row->chatId, $participantId, $approve));
        } finally {
            // Recusada a resposta, o pedido pode já ter sido respondido no celular.
            Cache::forget(self::requestsKey($row));
        }
        $this->done($approve ? 'approve' : 'reject', $row, $c, ['participantId' => $participantId]);
        if ($approve) {
            $this->reload($row);
        }

        return $this->requests($id);
    }

    /** Link de convite. Só administradores o veem; `$renew` faz o anterior parar de funcionar. */
    public function link(string $id, bool $renew): string
    {
        [$row, $group, $c] = $this->member($id);
        self::assertAdmin($group);
        $link = $this->call($c, fn (WahaClient $client) => $client->inviteLink((string) $row->chatId, $renew));
        if ($renew) {
            $this->done('link', $row, $c, []);
        }

        return $link;
    }

    /** O número sai do grupo; a conversa fica, só para leitura. @return array<string, mixed> */
    public function leave(string $id): array
    {
        [$row, $group, $c] = $this->member($id);
        $this->call($c, fn (WahaClient $client) => $client->leaveGroup((string) $row->chatId));
        $group->update(['leftAt' => Carbon::now()]);
        $this->done('leave', $row, $c, []);

        return $this->get($id);
    }

    // ---------------------------------------------------------------- apoio

    private function open(string $id): WhatsAppConversation
    {
        $row = $this->access->conversation($id);

        return $row->isGroup ? $row : throw Errors::notFound('Esta conversa não é de um grupo.');
    }

    /** @return array{0: WhatsAppConversation, 1: WhatsAppGroup, 2: WhatsAppConnection} */
    private function member(string $id): array
    {
        $row = $this->open($id);
        $c = WhatsAppConnection::query()->where('id', $row->connectionId)->firstOrFail();
        $group = WhatsAppGroup::query()->where('conversationId', $row->id)->first() ?? $this->reload($row)
            ?? throw Errors::rule('WHATSAPP_GROUP_UNAVAILABLE', 'Os dados deste grupo ainda não chegaram do WhatsApp. Tente de novo em instantes.');
        if ($group->leftAt !== null) {
            throw Errors::rule('WHATSAPP_GROUP_LEFT', 'O número do escritório não faz mais parte deste grupo.');
        }

        return [$row, $group, $c];
    }

    private static function assertAdmin(WhatsAppGroup $g): void
    {
        if (! self::isAdmin($g)) {
            throw Errors::rule('WHATSAPP_GROUP_NOT_ADMIN', 'Só administradores do grupo podem fazer isso. Peça a um deles para tornar o número do escritório administrador.');
        }
    }

    /** Lê o grupo de novo. Sem resposta, fica a última cópia. */
    private function reload(WhatsAppConversation $row): ?WhatsAppGroup
    {
        $c = WhatsAppConnection::query()->where('id', $row->connectionId)->firstOrFail();
        if ($c->status !== 'ACTIVE') {
            return null;
        }
        try {
            $this->groups->store($c, $this->sessions->client($c)->groupInfo((string) $row->chatId));
        } catch (WahaException|AppError $e) {
            Log::info('[WhatsApp] Dados do grupo não conferidos: '.$e->getMessage());
            // Quem não está mais no grupo não pode ler os dados dele.
            if ($e instanceof WahaException && ! $e->sessionDown && preg_match('/not.?participa|status 40[34]|forbidden|item-not-found/i', $e->getMessage()) === 1) {
                WhatsAppGroup::query()->where('conversationId', $row->id)->whereNull('leftAt')->update(['leftAt' => Carbon::now(), 'syncedAt' => Carbon::now()]);
            }
        }

        return WhatsAppGroup::query()->where('conversationId', $row->id)->first();
    }

    /**
     * @template T
     *
     * @param  callable(WahaClient): T  $do
     * @return T
     */
    private function call(WhatsAppConnection $c, callable $do): mixed
    {
        if ($c->suspended) {
            throw Errors::planLimit('Este número passou do limite do plano: ele continua recebendo, mas não envia nem muda grupos.', ['limit' => 'whatsappNumbers']);
        }
        try {
            return $do($this->sessions->client($c));
        } catch (WahaException $e) {
            Log::warning('[WhatsApp] Mudança no grupo recusada: '.$e->getMessage());
            if ($e->restriction !== null) {
                $this->sessions->restrictedBy($c, $e->restriction);
            }
            throw Errors::rule('WHATSAPP_QR_FAILED', match (true) {
                $e->restriction !== null => 'O WhatsApp restringiu este número por um tempo e não aceitou a mudança. Espere o prazo, sem reconectar o número.',
                // Só a criação fica em dúvida: as outras mudanças, repetidas, dão no mesmo.
                $e->unconfirmed => self::UNCONFIRMED,
                $e->sessionDown => 'O número está sem conexão com o WhatsApp. Nada mudou no grupo.',
                $e->overLimit => 'O WhatsApp pediu para esperar um pouco antes de outra mudança. Tente de novo em alguns minutos.',
                preg_match('/\b(401|403)\b|not-authorized|forbidden/i', $e->getMessage()) === 1 => 'O WhatsApp não autorizou a mudança. Confira se o número do escritório é administrador do grupo.',
                default => 'O WhatsApp não aceitou a mudança agora. Tente de novo em instantes.',
            });
        }
    }

    /** @param array<string, mixed> $after */
    private function done(string $action, WhatsAppConversation $row, WhatsAppConnection $c, array $after): void
    {
        $this->audit->log(['action' => 'whatsapp.group.'.$action, 'entity' => 'WhatsAppConversation', 'entityId' => $row->id, 'after' => $after]);
        $this->access->changed($c, $row->id);
    }
}
