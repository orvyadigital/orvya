<?php

namespace App\Modules\WhatsApp\Qr;

use App\Core\Jobs\JobHandle;
use App\Core\Jobs\JobsService;
use App\Core\Services\StorageService;
use App\Models\WhatsAppConnection;
use App\Models\WhatsAppConversation;
use App\Models\WhatsAppQrSession;
use App\Modules\WhatsApp\ConversationStore;
use App\Modules\WhatsApp\InboundService;
use App\Modules\WhatsApp\WhatsAppAccess;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Log;

/**
 * Conversas, nomes e fotos do celular. As conversas e a agenda chegam sozinhas ao serviço depois de parear, aos poucos, e são
 * lidas de lá, sem pedir nada ao WhatsApp: por isso a importação passa mais de uma vez. Foto de perfil é pedida ao WhatsApp,
 * uma de cada vez e com intervalo, porque muitos pedidos seguidos contam contra o número.
 */
class QrHistory
{
    public const JOB_IMPORT = 'whatsapp.qr.import';

    public const JOB_CONTACTS = 'whatsapp.qr.contacts';

    public const JOB_PHOTO = 'whatsapp.qr.photo';

    private const CURRENT = 'whatsapp:qr:import:';

    private const DAYS = 180;

    private const ROUNDS = 4;

    private const ROUND_WAIT = 240000;

    private const CHATS_PER_JOB = 20;

    private const MAX_CHATS = 1000;

    private const MESSAGES_PER_CHAT = 300;

    /** Arquivo mais antigo que isto só é baixado quando alguém pede. */
    private const MEDIA_DAYS = 14;

    private const MEDIA_SPACING = 3000;

    private const PHOTO_DAYS = 15;

    private const PHOTOS_PER_DAY = 200;

    private const PHOTO_PAUSE = 'whatsapp:qr:photo-pause:';

    private const ACKS = [-1 => 'ERROR', 2 => 'DELIVERED', 3 => 'READ', 4 => 'PLAYED'];

    public function __construct(
        private QrConnection $sessions,
        private InboundService $inbound,
        private WhatsAppAccess $access,
        private StorageService $storage,
        private JobsService $jobs,
    ) {}

    // ---------------------------------------------------------------- conversas

    /** O celular manda o histórico aos poucos, logo depois de parear. */
    public static function begin(JobsService $jobs, WhatsAppConnection $c, Carbon $pairedAt): void
    {
        $since = (int) $pairedAt->getTimestampMs();
        Cache::put(self::CURRENT.$c->id, $since, 86400);
        $jobs->enqueue(self::JOB_IMPORT, ['id' => $c->id, 'round' => 1, 'offset' => 0, 'since' => $since], ['delay' => 20000, 'attempts' => 5, 'backoff' => ['type' => 'exponential', 'delay' => 15000]]);
        QrGroups::schedule($jobs, $c, 45000);
    }

    /** @param array{id: string, round: int, offset: int, since: int} $d */
    public function import(array $d, JobHandle $job): void
    {
        $c = $this->active($d['id']);
        if (! $c || $c->historySync !== 'RUNNING') {
            return;
        }
        // Conectado de novo no meio da importação: só a mais nova continua.
        if ((int) Cache::get(self::CURRENT.$c->id, $d['since']) !== (int) $d['since']) {
            return;
        }
        [$round, $offset] = [(int) $d['round'], (int) $d['offset']];
        try {
            $client = $this->sessions->client($c);
            if ($offset === 0) {
                $this->names($c, $client);
            }
            $chats = $client->chats(self::CHATS_PER_JOB, $offset);
            foreach ($chats as $chat) {
                $this->chat($c, $client, $chat, Carbon::createFromTimestampMsUTC((int) $d['since'])->startOfSecond());
            }
        } catch (WahaException $e) {
            if ($e->transient() && $job->attemptsMade + 1 < $job->maxAttempts) {
                throw $e;
            }
            Log::warning('[WhatsApp] Importação do celular interrompida: '.$e->getMessage());
            WhatsAppConnection::query()->where('id', $c->id)->where('historySync', 'RUNNING')->update(['historySync' => 'FAILED']);
            $this->access->changed($c);

            return;
        }
        $offset += self::CHATS_PER_JOB;
        $more = count($chats) === self::CHATS_PER_JOB && $offset < self::MAX_CHATS;
        $done = ! $more && $round >= self::ROUNDS;
        $progress = $done ? 100 : min(99, (int) round(100 * ($round - 1 + ($more ? $offset / ($offset + 5 * self::CHATS_PER_JOB) : 1)) / self::ROUNDS));
        WhatsAppConnection::query()->where('id', $c->id)->where('historySync', 'RUNNING')->update(['historyProgress' => max($progress, $c->historyProgress), 'historySync' => $done ? 'DONE' : 'RUNNING']);
        $this->access->changed($c);
        if (! $done) {
            $this->jobs->enqueue(self::JOB_IMPORT, ['round' => $more ? $round : $round + 1, 'offset' => $more ? $offset : 0] + $d,
                ['delay' => $more ? 3000 : self::ROUND_WAIT, 'attempts' => 5, 'backoff' => ['type' => 'exponential', 'delay' => 15000]]);
        }
    }

    /** @param array<string, mixed> $chat */
    private function chat(WhatsAppConnection $c, WahaClient $client, array $chat, Carbon $pairedAt): void
    {
        $id = is_array($chat['id'] ?? null) ? ($chat['id']['_serialized'] ?? '') : ($chat['id'] ?? '');
        $who = QrMessage::chat((string) $id, null, $client->phoneOf(...));
        if ($who === null || ($who['isGroup'] && ! $c->groupsEnabled) || QrInbound::self($c, $who['waId'])) {
            return;
        }
        $rows = [];
        $recent = Carbon::now()->subDays(self::MEDIA_DAYS);
        foreach ($client->messages((string) $id, self::MESSAGES_PER_CHAT, Carbon::now()->subDays(self::DAYS)->getTimestamp()) as $m) {
            $data = QrMessage::parse($c, $m);
            // Depois do pareamento, a mensagem chega como evento: gravada aqui, ela não contaria como não lida nem avisaria.
            if ($data === null || $data['sentAt']->gte($pairedAt)) {
                continue;
            }
            if (isset($data['mediaId']) && $data['sentAt']->lt($recent)) {
                $data['mediaStatus'] = 'FAILED';
            }
            $rows[] = $data + InboundService::past(($m['fromMe'] ?? false) !== true, self::ACKS[(int) ($m['ack'] ?? 0)] ?? '');
        }
        if ($rows === []) {
            return;
        }
        $name = is_string($chat['name'] ?? null) && trim($chat['name']) !== '' && ! preg_match('/^[\d\s+()@.-]+(c\.us|lid)?$/D', $chat['name']) ? trim($chat['name']) : null;
        $agenda = $who['waId'] !== null ? ConversationStore::knownName($c->id, $who['waId']) : null;
        $this->inbound->saveHistory($c, $who['waId'], $who['bsuid'], $agenda ?? $name ?? ($who['isGroup'] ? 'Grupo' : null), $rows, ['chatId' => $who['chatId'], 'isGroup' => $who['isGroup']], self::MEDIA_SPACING);
    }

    // ---------------------------------------------------------------- nomes

    public function contacts(string $id): void
    {
        if ($c = $this->active($id)) {
            try {
                $this->names($c, $this->sessions->client($c));
                $this->access->changed($c);
            } catch (WahaException $e) {
                Log::warning('[WhatsApp] Nomes da agenda não lidos: '.$e->getMessage());
            }
        }
    }

    /** Agenda do celular: só dá nome às conversas. Quem nunca conversou com o escritório não vira registro no Orvya. */
    private function names(WhatsAppConnection $c, WahaClient $client): void
    {
        for ($offset = 0; $offset < 10000; $offset += 500) {
            $page = $client->contacts(500, $offset);
            foreach ($page as $p) {
                $waId = QrMessage::phone(is_string($p['id'] ?? null) ? $p['id'] : null);
                $name = is_string($p['name'] ?? null) ? trim($p['name']) : '';
                if ($waId !== null && $name !== '') {
                    $this->inbound->agendaName($c, $waId, $name);
                }
            }
            if (count($page) < 500) {
                break;
            }
        }
        WhatsAppConnection::query()->where('id', $c->id)->where('contactsSync', 'RUNNING')->update(['contactsSync' => 'DONE']);
    }

    // ---------------------------------------------------------------- fotos

    /** Uma foto por vez: a da conversa mais recente que ainda não tem, ou que tem uma antiga. */
    public function photo(string $id): void
    {
        $c = $this->active($id);
        $today = 'whatsapp:qr:photos:'.$id.':'.Carbon::now()->format('Ymd');
        if (! $c || SendGuard::restricted($c) || Cache::has(self::PHOTO_PAUSE.$id) || (int) Cache::get($today, 0) >= self::PHOTOS_PER_DAY) {
            return;
        }
        $conversation = WhatsAppConversation::query()->where('connectionId', $c->id)->whereNotNull('chatId')->where('lastMessageAt', '>', Carbon::now()->subDays(self::DAYS))
            ->where(static fn ($q) => $q->whereNull('photoAt')->orWhere('photoAt', '<', Carbon::now()->subDays(self::PHOTO_DAYS)))
            ->orderByRaw('"photoAt" ASC NULLS FIRST')->orderByDesc('lastMessageAt')->first();
        if (! $conversation) {
            return;
        }
        Cache::put($today, (int) Cache::get($today, 0) + 1, 2 * 86400);
        try {
            $photo = $this->sessions->client($c)->photo((string) $conversation->chatId);
        } catch (WahaException $e) {
            if ($e->overLimit) {
                Cache::put(self::PHOTO_PAUSE.$id, 1, 12 * 3600);
            } elseif (! $e->sessionDown) {
                // Quem esconde a foto responde com erro: só se pergunta de novo no prazo comum.
                $conversation->update(['photoAt' => Carbon::now()]);
            }
            Log::info('[WhatsApp] Foto de perfil não lida: '.$e->getMessage());

            return;
        }
        $old = $conversation->photoKey;
        $key = null;
        if ($photo) {
            $key = $this->storage->key($c->tenantId, 'whatsapp/'.$conversation->id, 'perfil.'.['image/jpeg' => 'jpg', 'image/png' => 'png', 'image/webp' => 'webp'][$photo['mime']]);
            $this->storage->put($key, $photo['bytes'], $photo['mime']);
        }
        if (! WhatsAppConversation::query()->where('id', $conversation->id)->update(['photoKey' => $key, 'photoAt' => Carbon::now()])) {
            $old = $key; // a conversa foi apagada nesse meio-tempo
        }
        if ($old) {
            $this->storage->remove($old);
        }
        $this->access->changed($c, $conversation->id);
    }

    // ---------------------------------------------------------------- rotinas

    /** A cada minuto: a fila de envio que ficou para trás e uma foto por número, em segundos diferentes. */
    public function tick(): void
    {
        foreach ($this->live() as $c) {
            app(QrSender::class)->resume($c);
            $this->jobs->enqueue(self::JOB_PHOTO, ['id' => $c->id, '__tenantId' => $c->tenantId], ['attempts' => 1, 'delay' => random_int(0, 50) * 1000, 'removeOnComplete' => ['age' => 600]]);
        }
    }

    public function daily(): void
    {
        foreach ($this->live() as $c) {
            $this->jobs->enqueue(self::JOB_CONTACTS, ['id' => $c->id, '__tenantId' => $c->tenantId], ['attempts' => 1, 'delay' => random_int(0, 1800) * 1000]);
            QrGroups::schedule($this->jobs, $c, random_int(1800, 3600) * 1000);
        }
    }

    private function live()
    {
        return WhatsAppConnection::admin()->where('mode', 'QR')->where('status', 'ACTIVE')->whereIn('id', WhatsAppQrSession::admin()->whereNotNull('connectionId')->select('connectionId'))->get(['id', 'tenantId', 'groupsEnabled']);
    }

    private function active(string $id): ?WhatsAppConnection
    {
        return WhatsAppConnection::query()->where('id', $id)->where('mode', 'QR')->where('status', 'ACTIVE')->first();
    }
}
