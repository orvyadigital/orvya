<?php

namespace App\Modules\WhatsApp;

use App\Core\Database\Db;
use App\Core\Jobs\JobsService;
use App\Core\Support\Crypto;
use App\Models\Alert;
use App\Models\WhatsAppConnection;
use App\Models\WhatsAppConversation;
use App\Models\WhatsAppMessage;
use App\Models\WhatsAppTemplate;
use App\Modules\Alerts\AlertsService;
use App\Modules\WhatsApp\Qr\GroupPeople;
use App\Modules\WhatsApp\Qr\QrGroups;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Log;
use RuntimeException;
use Throwable;

/**
 * O que chega da Meta para um número: mensagens ao vivo, o que a equipe mandou pelo celular (eco), histórico, agenda,
 * situação dos envios e avisos da conta. Roda no contexto do escritório.
 */
class InboundService
{
    /** Situações em ordem: a Meta entrega fora de ordem, e uma atrasada não volta atrás. */
    private const RANK = ['SENDING' => 0, 'UNCONFIRMED' => 1, 'SENT' => 2, 'DELIVERED' => 3, 'READ' => 4, 'PLAYED' => 5];

    private const HISTORY_DECLINED = 2593109;

    /** Prazo do ID de um arquivo na Meta: a mídia do histórico espera a mensagem dela por este tempo. */
    private const MEDIA_WAIT = 7 * 86400;

    /** Número que caiu e voltou: desde quando faltam mensagens e a hora da volta. */
    private const RETURNED = 'whatsapp:returned:';

    /** Na Coexistência, o histórico do celular pode levar dias para chegar inteiro. */
    private const RETURNED_WAIT = 7 * 86400;

    /** Depois de uma queda longa, o que é mais antigo que isto entra só como histórico, como numa primeira conexão. */
    private const MISSED_DAYS = 14;

    public function __construct(
        private ConversationStore $conversations,
        private WhatsAppAccess $access,
        private ConnectionService $connections,
        private JobsService $jobs,
        private AlertsService $alerts,
    ) {}

    /** @param array<string, mixed> $value @param bool $last não espera mais pela mensagem que ainda não chegou */
    public function handle(WhatsAppConnection $c, string $field, array $value, bool $last): void
    {
        match ($field) {
            'messages' => $this->messages($c, $value, $last),
            'smb_message_echoes', 'message_echoes' => $this->echoes($c, $value, $last),
            'history' => $this->history($c, $value),
            'smb_app_state_sync' => $this->agenda($c, $value),
            'account_update' => $this->account($c, $value),
            'message_template_status_update', 'template_category_update' => $this->template($c, $value),
            default => null,
        };
    }

    // ---------------------------------------------------------------- mensagens ao vivo

    /** @param array<string, mixed> $value */
    private function messages(WhatsAppConnection $c, array $value, bool $last): void
    {
        $names = self::names($value);
        $missing = false;
        foreach (array_filter((array) ($value['messages'] ?? []), 'is_array') as $m) {
            $waId = Numbers::digits(isset($m['from']) ? (string) $m['from'] : null);
            $bsuid = isset($m['from_user_id']) ? (string) $m['from_user_id'] : null;
            if ($this->special($c, $m, 'in', $waId, $bsuid, $missing)) {
                continue;
            }
            $this->store($c, $m, $waId, $bsuid, $names[$bsuid ?? ''] ?? $names[$waId ?? ''] ?? null, 'IN', 'CUSTOMER', 'RECEIVED');
        }
        foreach (array_filter((array) ($value['statuses'] ?? []), 'is_array') as $s) {
            $missing = ! $this->status($c, $s) || $missing;
        }
        if ($missing && ! $last) {
            throw new RuntimeException('Situação ou mudança de uma mensagem que ainda não chegou.');
        }
    }

    /** O que saiu pelo celular do escritório. @param array<string, mixed> $value */
    private function echoes(WhatsAppConnection $c, array $value, bool $last): void
    {
        $missing = false;
        foreach (array_filter((array) ($value['message_echoes'] ?? []), 'is_array') as $m) {
            $waId = Numbers::digits(isset($m['to']) ? (string) $m['to'] : null);
            $bsuid = isset($m['to_user_id']) ? (string) $m['to_user_id'] : null;
            if ($this->special($c, $m, 'out', $waId, $bsuid, $missing)) {
                continue;
            }
            $this->store($c, $m, $waId, $bsuid, null, 'OUT', 'PHONE', 'SENT');
        }
        if ($missing && ! $last) {
            throw new RuntimeException('Mudança de uma mensagem que ainda não chegou.');
        }
    }

    /** @param array<string, mixed> $value @return array<string, string> nome do perfil pelo telefone e pelo BSUID */
    private static function names(array $value): array
    {
        $out = [];
        foreach (array_filter((array) ($value['contacts'] ?? []), 'is_array') as $p) {
            $name = $p['profile']['name'] ?? null;
            if (is_string($name) && $name !== '') {
                foreach (['wa_id', 'user_id'] as $k) {
                    if (isset($p[$k])) {
                        $out[(string) $p[$k]] = $name;
                    }
                }
            }
        }

        return $out;
    }

    /**
     * Reação, edição, exclusão e troca de número mudam o que já existe, sem criar mensagem.
     *
     * @param  array<string, mixed>  $m
     * @param  bool  $missing  fica verdadeiro quando a mensagem a mudar ainda não chegou: quem chama tenta de novo depois
     */
    public function special(WhatsAppConnection $c, array $m, string $side, ?string $waId, ?string $bsuid, bool &$missing = false): bool
    {
        $type = $m['type'] ?? null;
        $at = is_numeric($m['timestamp'] ?? null) ? Carbon::createFromTimestampUTC((int) $m['timestamp']) : Carbon::now();
        if ($type === 'reaction') {
            $wamid = (string) ($m['reaction']['message_id'] ?? '');
            $target = $this->byWamid($wamid);
            $missing = $missing || (! $target && $wamid !== '');
            if ($target && self::newest('reaction:'.$side.':'.($m['reaction']['from'] ?? ''), $target, $at)) {
                $emoji = trim((string) ($m['reaction']['emoji'] ?? ''));
                SendService::setReaction($target->id, $side, $emoji, $side === 'in' && isset($m['reaction']['from']) ? (string) $m['reaction']['from'] : null);
                $this->access->changed($c, $target->conversationId);
                if ($side === 'in' && $emoji !== '') {
                    app(BrowserPush::class)->queue(BrowserPush::REACTION, WhatsAppConversation::query()->where('id', $target->conversationId)->firstOrFail(), $target->id, mb_substr($emoji, 0, 16));
                }
            }

            return true;
        }
        if ($type === 'edit' || $type === 'revoke') {
            $wamid = (string) ($m[$type]['original_message_id'] ?? '');
            $target = $this->byWamid($wamid);
            $missing = $missing || (! $target && $wamid !== '');
            // Em grupo, um administrador apaga também a mensagem dos outros.
            if ($target && ($target->direction === ($side === 'in' ? 'IN' : 'OUT') || ($type === 'revoke' && ($m['admin'] ?? false) === true)) && ($type === 'revoke' || self::newest('edit', $target, $at))) {
                self::rewrite($target, $type === 'revoke' ? ['revokedAt' => Carbon::now()] : [
                    'body' => mb_substr((string) ($m['edit']['message']['text']['body'] ?? $m['edit']['message']['image']['caption'] ?? $target->body), 0, 65536), 'editedAt' => Carbon::now(),
                ]);
                $this->access->changed($c, $target->conversationId);
            }

            return true;
        }
        if ($type === 'system') {
            $new = Numbers::digits(isset($m['system']['wa_id']) ? (string) $m['system']['wa_id'] : null);
            $newUser = isset($m['system']['user_id']) ? (string) $m['system']['user_id'] : null;
            Db::tx(function () use ($c, $waId, $bsuid, $new, $newUser) {
                $row = $this->conversations->resolve($c, $waId, $bsuid, null);
                $taken = static fn (string $column, array $values) => WhatsAppConversation::query()->where('connectionId', $c->id)->whereIn($column, $values)->where('id', '<>', $row?->id)->exists();
                $patch = array_filter(['waId' => $new !== null && ! $taken('waId', Numbers::variants($new)) ? $new : null, 'bsuid' => $newUser !== null && ! $taken('bsuid', [$newUser]) ? $newUser : null]);
                if ($row && $patch !== []) {
                    $row->update($patch);
                }
            });

            return true;
        }

        return false;
    }

    /** Editada ou apagada, a mensagem mais recente muda também a prévia da conversa. @param array<string, mixed> $change */
    private static function rewrite(WhatsAppMessage $m, array $change): void
    {
        Db::tx(static function () use ($m, $change) {
            $conversation = WhatsAppConversation::query()->where('id', $m->conversationId)->lockForUpdate()->first();
            $m->update($change);
            $last = WhatsAppMessage::query()->where('conversationId', $m->conversationId)->where('type', '<>', QrGroups::NOTICE)->orderByDesc('sentAt')->orderByDesc('seq')->value('id');
            if ($conversation && $last === $m->id) {
                $conversation->update(['lastPreview' => self::preview($conversation, $m)]);
            }
        });
    }

    /** A mudança que esperou pela mensagem pode ser retomada depois de uma mais nova: a antiga não a desfaz. */
    private static function newest(string $change, WhatsAppMessage $target, Carbon $at): bool
    {
        $key = 'whatsapp:changed:'.$target->id.':'.$change;
        if ((int) Cache::get($key) > $at->getTimestamp()) {
            return false;
        }
        Cache::put($key, $at->getTimestamp(), 3600);

        return true;
    }

    private function byWamid(string $wamid): ?WhatsAppMessage
    {
        return $wamid === '' ? null : WhatsAppMessage::query()->where('wamid', $wamid)->first();
    }

    /** @param array<string, mixed> $m */
    private function store(WhatsAppConnection $c, array $m, ?string $waId, ?string $bsuid, ?string $name, string $direction, string $origin, string $status): void
    {
        $this->save($c, MessageParser::parse($m), $waId, $bsuid, $name, $direction, $origin, $status);
    }

    /**
     * Mensagem ao vivo já nas colunas de WhatsAppMessage.
     *
     * @param  array<string, mixed>  $data
     * @param  array{chatId?: string, isGroup?: bool}  $chat  endereço da conversa no aparelho conectado (modo QR)
     */
    public function save(WhatsAppConnection $c, array $data, ?string $waId, ?string $bsuid, ?string $name, string $direction, string $origin, string $status, array $chat = []): void
    {
        if ($data['wamid'] === null) {
            return;
        }
        $created = Db::tx(function () use ($c, $waId, $bsuid, $name, $direction, $origin, $status, $data, $chat) {
            $conversation = $this->conversations->resolve($c, $waId, $bsuid, $name);
            if (! $conversation) {
                return null;
            }
            if ($chat !== []) {
                $conversation->update($chat);
            }
            if ($known = $this->byWamid($data['wamid'])) {
                return $known->isHistory || $known->direction !== $direction ? null : [WhatsAppConversation::query()->where('id', $known->conversationId)->firstOrFail(), $known, null];
            }
            $message = WhatsAppMessage::query()->create($data + ['tenantId' => $c->tenantId, 'conversationId' => $conversation->id, 'direction' => $direction, 'origin' => $origin, 'status' => $status]);
            $first = $conversation->unreadCount === 0;
            $patch = self::touch($conversation, $message);
            if ($direction === 'IN' && self::silenced($c, $conversation)) {
                $first = null;
            } elseif ($direction === 'IN') {
                $patch += ['unreadCount' => $conversation->unreadCount + 1] + ConversationLog::reopen($conversation);
                if (! $conversation->lastInboundAt || $data['sentAt']->gt($conversation->lastInboundAt)) {
                    $patch['lastInboundAt'] = $data['sentAt'];
                }
            } else {
                // Alguém respondeu pelo celular: a conversa foi lida e o Orvya IA para.
                $patch += ['unreadCount' => 0, 'aiState' => 'HUMAN'];
            }
            $conversation->update($patch);

            return [$conversation, $message, $first];
        });
        if (! $created) {
            return;
        }
        // Mensagem já gravada (`$first` nulo): o evento falhou depois de gravá-la, e o que faltou é retomado. Arquivo e resposta
        // automática têm `jobId` próprio e não entram duas vezes na fila; o aviso é conferido em `unannounced`.
        [$conversation, $message, $first] = $created;
        if ($message->mediaStatus === 'PENDING') {
            $this->jobs->enqueue(MediaService::JOB, ['id' => $message->id], ['jobId' => 'wa-media-'.$message->id, 'attempts' => 5, 'backoff' => ['type' => 'exponential', 'delay' => 10000]]);
        }
        $this->access->changed($c, $conversation->id);
        if ($direction !== 'IN' || self::silenced($c, $conversation)) {
            return;
        }
        // Número sem autorização da Meta não envia: a IA não responderia, e a equipe precisa saber.
        $auto = $c->aiMode === 'AUTO' && $c->mode !== 'QR' && $c->status === 'ACTIVE' && ! $c->suspended && $conversation->aiState !== 'HUMAN';
        if ($auto) {
            ReplyAssistant::schedule($this->jobs, $conversation->id, $message);

            return;
        }
        // No navegador, uma notificação por mensagem; no sino, uma por conversa.
        app(BrowserPush::class)->queue(BrowserPush::MESSAGE, $conversation, $message->id);
        if ($first ?? $this->unannounced($conversation)) {
            $this->notifyNew($c, $conversation);
        }
    }

    /** No modo QR o bloqueio é só do Orvya, e o contato continua escrevendo: a mensagem fica guardada, sem chamar ninguém. */
    private static function silenced(WhatsAppConnection $c, WhatsAppConversation $conversation): bool
    {
        return $c->mode === 'QR' && $conversation->blockedAt !== null;
    }

    /** Prévia da lista, se a mensagem for a mais recente. @return array<string, mixed> */
    public static function touch(WhatsAppConversation $conversation, WhatsAppMessage $m): array
    {
        return $conversation->lastMessageAt && $m->sentAt->lt($conversation->lastMessageAt) ? []
            : ['lastMessageAt' => $m->sentAt, 'lastPreview' => self::preview($conversation, $m), 'lastDirection' => $m->direction];
    }

    private static function preview(WhatsAppConversation $conversation, WhatsAppMessage $m): string
    {
        return $m->revokedAt !== null ? 'Mensagem apagada' : MessageParser::preview($m->type, self::readable($conversation, $m));
    }

    /** Texto com o nome de quem foi marcado, e não o número. */
    public static function readable(WhatsAppConversation $conversation, WhatsAppMessage $m): ?string
    {
        $payload = (array) $m->payload;

        return $conversation->isGroup && (! empty($payload['mentions']) || ! empty($payload['mentionAll'])) ? GroupPeople::of($conversation)->mentions($m->body, $payload)[0] : $m->body;
    }

    /** A conversa tem mensagem não lida e ninguém foi avisado desde a primeira delas. */
    private function unannounced(WhatsAppConversation $conversation): bool
    {
        if ($conversation->unreadCount === 0) {
            return false;
        }
        $unread = WhatsAppMessage::query()->where('conversationId', $conversation->id)->where('direction', 'IN')->where('isHistory', false)
            ->orderByDesc('seq')->limit($conversation->unreadCount)->select('id');
        $since = WhatsAppMessage::query()->whereIn('id', $unread)->min('createdAt');

        return $since !== null && ! Alert::admin()->where('tenantId', $conversation->tenantId)->where('link', self::link($conversation))->where('createdAt', '>=', $since)->exists();
    }

    private static function link(WhatsAppConversation $conversation): string
    {
        return '/app/crm/conversas/'.$conversation->id;
    }

    /** Um aviso no sino por conversa que passa a ter mensagem não lida, sem o conteúdo dela. */
    private function notifyNew(WhatsAppConnection $c, WhatsAppConversation $conversation): void
    {
        try {
            $who = $conversation->contactId ? $conversation->contact?->name : null;
            $this->alerts->notify($this->access->listenerIds($c, $conversation), [
                'tenantId' => $c->tenantId, 'category' => 'OTHER', 'title' => $conversation->isGroup ? 'Nova mensagem no grupo '.($conversation->profileName ?? 'do WhatsApp')
                    : 'Nova mensagem de '.($who ?? $conversation->profileName ?? Numbers::display($conversation->waId) ?? 'um cliente').' no WhatsApp',
                'link' => self::link($conversation), 'prefKey' => 'whatsapp',
            ]);
        } catch (Throwable $e) {
            Log::warning('[WhatsApp] Aviso de mensagem nova não criado: '.$e->getMessage());
        }
    }

    // ---------------------------------------------------------------- situação dos envios

    /** @param array<string, mixed> $s @param bool $quiet só avisa as telas se a situação mudou @return bool a mensagem existe */
    public function status(WhatsAppConnection $c, array $s, bool $quiet = false): bool
    {
        $wamid = (string) ($s['id'] ?? '');
        $status = strtoupper((string) ($s['status'] ?? ''));
        if ($wamid === '' || (! isset(self::RANK[$status]) && $status !== 'FAILED')) {
            return true;
        }
        // Situação de uma reação do escritório: não é mensagem, e só a recusa muda a tela.
        if ($reacted = Cache::get(SendService::REACTION.$wamid)) {
            if ($status === 'FAILED' && ($target = SendService::setReaction((string) $reacted, 'out', ''))) {
                $this->connections->observe($c, isset($s['errors'][0]['code']) ? (int) $s['errors'][0]['code'] : null);
                $this->access->changed($c, $target->conversationId);
            }

            return true;
        }
        $message = Db::tx(function () use ($wamid, $status, $s) {
            $m = WhatsAppMessage::query()->where('wamid', $wamid)->lockForUpdate()->first();
            if (! $m) {
                return null;
            }
            $now = self::RANK[$m->status] ?? null;
            if ($status === 'FAILED') {
                if ($m->direction === 'OUT' && $now !== null && $now < self::RANK['DELIVERED']) {
                    $code = isset($s['errors'][0]['code']) ? (int) $s['errors'][0]['code'] : null;
                    $m->update(['status' => 'FAILED', 'errorCode' => $code, 'errorText' => MetaException::describe($code) ?? 'O WhatsApp não entregou a mensagem.']);
                }
            } elseif ($now !== null && self::RANK[$status] > $now) {
                $m->update(['status' => $status]);
            }

            return $m;
        });
        if ($message === null) {
            return false;
        }
        if ($status === 'FAILED') {
            $this->connections->observe($c, isset($s['errors'][0]['code']) ? (int) $s['errors'][0]['code'] : null);
        } elseif ($c->paymentIssueAt !== null && self::RANK[$status] >= self::RANK['DELIVERED'] && isset($s['timestamp']) && (int) $s['timestamp'] > $c->paymentIssueAt->getTimestamp()) {
            WhatsAppConnection::query()->where('id', $c->id)->update(['paymentIssueAt' => null]);
        }
        if ($status === 'FAILED' && $message->status === 'FAILED' && $message->origin === 'AI') {
            app(ReplyAssistant::class)->undelivered($c, $message->conversationId);
        } elseif ($message->status === 'FAILED' && $message->wasChanged('status')) {
            app(ConversationLog::class)->unsent($c, $message->id);
        }
        if (! $quiet || $message->wasChanged('status')) {
            $this->access->changed($c, $message->conversationId);
        }

        return true;
    }

    // ---------------------------------------------------------------- importação do celular

    /** @param array<string, mixed> $value */
    private function history(WhatsAppConnection $c, array $value): void
    {
        foreach (array_filter((array) ($value['history'] ?? []), 'is_array') as $chunk) {
            foreach ((array) ($chunk['errors'] ?? []) as $e) {
                WhatsAppConnection::query()->where('id', $c->id)->update(['historySync' => (int) ($e['code'] ?? 0) === self::HISTORY_DECLINED ? 'DECLINED' : 'FAILED']);
            }
            foreach (array_filter((array) ($chunk['threads'] ?? []), 'is_array') as $thread) {
                $this->thread($c, $thread);
            }
            $progress = isset($chunk['metadata']['progress']) ? max(0, min(100, (int) $chunk['metadata']['progress'])) : null;
            if ($progress !== null) {
                WhatsAppConnection::query()->where('id', $c->id)->where('historyProgress', '<=', $progress)->update(['historyProgress' => $progress, 'historySync' => $progress >= 100 ? 'DONE' : 'RUNNING']);
            }
        }
        // As mídias dos últimos 14 dias vêm à parte, em mensagens avulsas com o mesmo ID: as do cliente em `messages` e as do
        // escritório em `message_echoes`. Podem chegar antes da mensagem: ficam guardadas até ela ser gravada.
        $media = array_filter([...(array) ($value['messages'] ?? []), ...(array) ($value['message_echoes'] ?? [])], 'is_array');
        $wamids = [];
        foreach ($media as $m) {
            $data = MessageParser::parse($m);
            if ($data['wamid'] !== null && isset($data['mediaId'])) {
                $columns = array_intersect_key($data, ['type' => 1, 'body' => 1, 'mediaId' => 1, 'mediaStatus' => 1, 'mediaMime' => 1, 'mediaName' => 1]);
                Cache::put(self::mediaKey($c, $data['wamid']), Crypto::encrypt((string) json_encode($columns, JSON_UNESCAPED_UNICODE)), self::MEDIA_WAIT);
                $wamids[] = $data['wamid'];
            }
        }
        $this->attachMedia($c, $wamids);
        if ($media === [] && ! isset($value['history'])) {
            // O conteúdo do evento é apagado: sem isto, um formato novo da Meta passaria sem deixar rastro.
            Log::warning('[WhatsApp] Histórico em formato desconhecido: '.implode(', ', array_keys($value)));
        }
        $this->access->changed($c);
    }

    private static function mediaKey(WhatsAppConnection $c, string $wamid): string
    {
        return 'whatsapp:history-media:'.$c->tenantId.':'.$wamid;
    }

    /**
     * Liga às mensagens já gravadas os arquivos do histórico que esperam por elas. Quem grava a mensagem e quem guarda o
     * arquivo chamam depois de terminar: em qualquer ordem, o último dos dois encontra o outro.
     *
     * @param  list<string>  $wamids
     */
    private function attachMedia(WhatsAppConnection $c, array $wamids): void
    {
        foreach (array_unique($wamids) as $wamid) {
            $key = self::mediaKey($c, $wamid);
            $waiting = Cache::get($key);
            $row = is_string($waiting) ? $this->byWamid($wamid) : null;
            if (! $row) {
                continue;
            }
            $data = (array) json_decode(Crypto::decrypt($waiting), true);
            // Só a que ainda não tem arquivo: outro processo pode ter acabado de baixá-lo.
            if (WhatsAppMessage::query()->where('id', $row->id)->whereNull('mediaKey')->update($data)) {
                $row->refresh();
                $this->jobs->enqueue(MediaService::JOB, ['id' => $row->id], ['jobId' => 'wa-media-'.$row->id.'-'.$data['mediaId'], 'attempts' => 5, 'backoff' => ['type' => 'exponential', 'delay' => 10000]]);
                $conversation = WhatsAppConversation::query()->where('id', $row->conversationId)->firstOrFail();
                if (($patch = self::touch($conversation, $row)) !== []) {
                    $conversation->update($patch);
                }
            }
            Cache::forget($key);
        }
    }

    /** @param array<string, mixed> $thread */
    private function thread(WhatsAppConnection $c, array $thread): void
    {
        $waId = Numbers::digits(isset($thread['id']) ? (string) $thread['id'] : null);
        $bsuid = isset($thread['context']['user_id']) ? (string) $thread['context']['user_id'] : null;
        $messages = array_values(array_filter((array) ($thread['messages'] ?? []), 'is_array'));
        if ($messages === [] || ($waId === null && $bsuid === null)) {
            return;
        }
        $rows = [];
        foreach ($messages as $m) {
            if (in_array($m['type'] ?? null, ['reaction', 'edit', 'revoke', 'system'], true)) {
                continue;
            }
            $from = Numbers::digits(isset($m['from']) ? (string) $m['from'] : null);
            $in = $from !== null && $waId !== null ? Numbers::key($from) === Numbers::key($waId) : isset($m['from_user_id']) && (string) $m['from_user_id'] === $bsuid;
            $rows[] = MessageParser::parse($m) + self::past($in, strtoupper((string) ($m['history_context']['status'] ?? '')));
        }
        $this->saveHistory($c, $waId, $bsuid, null, $rows);
        // Inclui as que já estavam gravadas: o evento pode ter caído antes de chegar aqui.
        $this->attachMedia($c, array_values(array_map(static fn ($m) => (string) $m['id'], array_filter($messages, static fn ($m) => ($m['type'] ?? null) === 'media_placeholder' && isset($m['id'])))));
    }

    /** Lado e situação de uma mensagem antiga. @return array{direction: string, origin: string, status: string} */
    public static function past(bool $in, string $state): array
    {
        return ['direction' => $in ? 'IN' : 'OUT', 'origin' => $in ? 'CUSTOMER' : 'PHONE',
            'status' => $in ? 'RECEIVED' : (in_array($state, ['DELIVERED', 'READ', 'PLAYED'], true) ? $state : ($state === 'ERROR' ? 'FAILED' : 'SENT'))];
    }

    /**
     * O número caiu e está voltando: o que os clientes escreveram nesse tempo chega junto do histórico do celular, e ninguém no
     * escritório viu. Chamar antes de gravar a volta. A conta começa na última mensagem que chegou, e não na hora da queda,
     * porque a ligação pode parar bem antes de a queda ser notada. Número desligado pelo próprio escritório volta só com histórico.
     */
    public static function returning(WhatsAppConnection $c): void
    {
        $key = self::RETURNED.$c->id;
        if ($c->status === 'DISCONNECTED') {
            Cache::forget($key);
        } elseif ($c->status === 'RECONNECT_REQUIRED') {
            $last = WhatsAppConversation::query()->where('connectionId', $c->id)->whereNotNull('lastInboundAt')->orderByDesc('lastInboundAt')->first(['id', 'lastInboundAt'])?->lastInboundAt;
            // Caiu de novo antes de a importação acabar: continua valendo a primeira queda.
            $since = min(max($c->connectedAt->getTimestamp(), (int) $last?->getTimestamp()), Cache::get($key)['since'] ?? PHP_INT_MAX);
            Cache::put($key, ['since' => max($since, Carbon::now()->subDays(self::MISSED_DAYS)->getTimestamp()), 'at' => Carbon::now()->getTimestamp()], self::RETURNED_WAIT);
        }
    }

    /**
     * Grava as mensagens antigas de uma conversa, sem aviso nem não lidas. As que já existem ficam como estão. Em número que
     * voltou de uma queda ({@see returning}), as desse tempo são novas, com a hora em que foram escritas.
     *
     * @param  list<array<string, mixed>>  $rows  colunas, com o lado e a situação ({@see past})
     * @param  array{chatId?: string, isGroup?: bool}  $chat
     * @param  int  $spacing  intervalo entre os arquivos a baixar, em milissegundos
     * @return int quantas entraram
     */
    public function saveHistory(WhatsAppConnection $c, ?string $waId, ?string $bsuid, ?string $name, array $rows, array $chat = [], int $spacing = 0): int
    {
        $returned = Cache::get(self::RETURNED.$c->id);
        [$conversation, $added, $waiting] = Db::tx(function () use ($c, $waId, $bsuid, $name, $rows, $chat, $spacing, $returned) {
            $conversation = $this->conversations->resolve($c, $waId, $bsuid, $name);
            if (! $conversation) {
                return [null, 0, 0];
            }
            $known = WhatsAppMessage::query()->whereIn('wamid', array_values(array_filter(array_column($rows, 'wamid'))))->pluck('wamid')->flip();
            $newest = null;
            $inbound = null;
            $missed = [];
            $added = 0;
            $files = 0;
            foreach ($rows as $data) {
                if ($data['wamid'] === null || isset($known[$data['wamid']])) {
                    continue;
                }
                $known[$data['wamid']] = true;
                $old = $returned === null || $data['sentAt']->getTimestamp() < $returned['since'];
                $row = WhatsAppMessage::query()->create($data + ['tenantId' => $c->tenantId, 'conversationId' => $conversation->id, 'isHistory' => $old]);
                $added++;
                if (! $old) {
                    $missed[] = $row;
                }
                if ($row->mediaStatus === 'PENDING') {
                    $this->jobs->enqueue(MediaService::JOB, ['id' => $row->id], ['jobId' => 'wa-media-'.$row->id, 'attempts' => 5, 'delay' => 5000 + $spacing * $files++, 'backoff' => ['type' => 'exponential', 'delay' => 10000]]);
                }
                $newest = ! $newest || $row->sentAt->gt($newest->sentAt) ? $row : $newest;
                $inbound = $row->direction === 'IN' && (! $inbound || $row->sentAt->gt($inbound)) ? $row->sentAt : $inbound;
            }
            $patch = $chat + ($newest ? self::touch($conversation, $newest) : []);
            // No modo QR não há janela de 24 horas: o que importa é a pessoa já ter escrito para o número.
            if ($c->mode === 'QR' && $inbound && (! $conversation->lastInboundAt || $inbound->gt($conversation->lastInboundAt))) {
                $patch['lastInboundAt'] = $inbound;
            }
            $waiting = $missed === [] || self::silenced($c, $conversation) ? 0 : self::unanswered($conversation, $missed);
            if ($waiting > 0) {
                $patch += ['unreadCount' => $conversation->unreadCount + $waiting] + ConversationLog::reopen($conversation);
            }
            if ($patch !== []) {
                $conversation->update($patch);
            }

            return [$conversation, $added, $waiting];
        });
        // Mensagem de horas atrás não chama o Orvya IA nem a notificação do navegador.
        if ($waiting > 0) {
            $this->access->changed($c, $conversation->id);
            $this->notifyReturned($c, $conversation, $returned['at']);
        }

        return $added;
    }

    /** Quantas o cliente escreveu depois da última resposta do escritório, que pode ter saído pelo celular. @param list<WhatsAppMessage> $messages */
    private static function unanswered(WhatsAppConversation $conversation, array $messages): int
    {
        $reply = WhatsAppMessage::query()->where('conversationId', $conversation->id)->where('direction', 'OUT')->whereNotIn('status', ['SENDING', 'FAILED'])
            ->orderByDesc('sentAt')->first(['id', 'sentAt'])?->sentAt;

        return count(array_filter($messages, static fn (WhatsAppMessage $m) => $m->direction === 'IN' && (! $reply || $m->sentAt->gt($reply))));
    }

    /** Um aviso por pessoa a cada volta do número, e não um por mensagem nem por conversa. */
    private function notifyReturned(WhatsAppConnection $c, WhatsAppConversation $conversation, int $at): void
    {
        try {
            $this->alerts->notify($this->access->listenerIds($c, $conversation), [
                'tenantId' => $c->tenantId, 'category' => 'OTHER', 'title' => "Chegaram mensagens enquanto o WhatsApp {$c->displayPhone} estava desconectado",
                'body' => 'Elas estão na caixa de entrada como não lidas, com a hora em que foram enviadas.', 'link' => '/app/crm/conversas', 'prefKey' => 'whatsapp',
                'dedupeKey' => self::RETURNED.$c->id.':'.$at,
            ]);
        } catch (Throwable $e) {
            Log::warning('[WhatsApp] Aviso das mensagens da queda não criado: '.$e->getMessage());
        }
    }

    /** Agenda do celular: só dá nome às conversas. @param array<string, mixed> $value */
    private function agenda(WhatsAppConnection $c, array $value): void
    {
        foreach (array_filter((array) ($value['state_sync'] ?? []), 'is_array') as $s) {
            $waId = Numbers::digits(isset($s['contact']['phone_number']) ? (string) $s['contact']['phone_number'] : null);
            if (($s['type'] ?? null) !== 'contact' || $waId === null) {
                continue;
            }
            $name = trim((string) ($s['contact']['full_name'] ?? $s['contact']['first_name'] ?? ''));
            if (($s['action'] ?? null) === 'remove' || $name === '') {
                ConversationStore::forgetName($c->id, $waId);
                WhatsAppConversation::query()->where('connectionId', $c->id)->whereIn('waId', Numbers::variants($waId))->update(['nameFromAgenda' => false]);

                continue;
            }
            $this->agendaName($c, $waId, $name);
        }
        WhatsAppConnection::query()->where('id', $c->id)->whereIn('contactsSync', ['REQUESTED', 'RUNNING'])->update(['contactsSync' => 'DONE']);
        $this->access->changed($c);
    }

    public function agendaName(WhatsAppConnection $c, string $waId, string $name): void
    {
        ConversationStore::rememberName($c->id, $waId, $name);
        WhatsAppConversation::query()->where('connectionId', $c->id)->whereIn('waId', Numbers::variants($waId))
            ->update(['profileName' => mb_substr($name, 0, 200), 'nameFromAgenda' => $c->mode !== 'QR']);
    }

    // ---------------------------------------------------------------- avisos da conta

    /** @param array<string, mixed> $value */
    private function account(WhatsAppConnection $c, array $value): void
    {
        $event = (string) ($value['event'] ?? '');
        $phone = Numbers::digits(isset($value['phone_number']) ? (string) $value['phone_number'] : null);
        if ($phone !== null && Numbers::key($phone) !== Numbers::key((string) Numbers::digits($c->displayPhone))) {
            return;
        }
        $reason = match ($event) {
            'PARTNER_REMOVED', 'ACCOUNT_OFFBOARDED' => match ($value['disconnection_info']['reason'] ?? null) {
                'PRIMARY_INACTIVITY' => 'O celular ficou muitos dias sem abrir o WhatsApp Business.',
                'COMPANION_INACTIVITY' => 'A conexão ficou muitos dias sem uso.',
                'CHANGE_NUMBER' => 'O número foi trocado no celular.',
                default => 'A conexão foi desfeita no celular ou na conta da Meta.',
            },
            'ACCOUNT_DELETED' => 'A conta do WhatsApp Business foi excluída na Meta.',
            'DISABLED_UPDATE' => 'A Meta desativou a conta do WhatsApp Business.',
            default => null,
        };
        if ($reason !== null) {
            $this->connections->lost($c, $reason);
        }
    }

    /** @param array<string, mixed> $value */
    private function template(WhatsAppConnection $c, array $value): void
    {
        $id = (string) ($value['message_template_id'] ?? '');
        $patch = array_filter([
            'status' => isset($value['event']) ? TemplatesService::status((string) $value['event']) : null,
            'rejectedReason' => isset($value['reason']) && $value['reason'] !== 'NONE' ? mb_substr((string) $value['reason'], 0, 200) : null,
            'category' => isset($value['new_category']) ? (string) $value['new_category'] : null,
        ]);
        if ($id !== '' && $patch !== []) {
            WhatsAppTemplate::query()->where('connectionId', $c->id)->where('metaId', $id)->update($patch);
            $this->access->changed($c);
        }
    }
}
