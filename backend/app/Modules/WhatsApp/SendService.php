<?php

namespace App\Modules\WhatsApp;

use App\Core\Context\Ctx;
use App\Core\Database\Db;
use App\Core\Errors\AppError;
use App\Core\Errors\Errors;
use App\Core\Services\EngineClient;
use App\Core\Services\RateLimitService;
use App\Core\Services\StorageService;
use App\Models\MessageTemplate;
use App\Models\WhatsAppConnection;
use App\Models\WhatsAppConversation;
use App\Models\WhatsAppMessage;
use App\Models\WhatsAppTemplate;
use App\Modules\Documents\DocumentsService;
use App\Modules\Tenants\PlanLimitsService;
use App\Modules\WhatsApp\Qr\GroupPeople;
use App\Modules\WhatsApp\Qr\GroupsService;
use App\Modules\WhatsApp\Qr\QrConnection;
use App\Modules\WhatsApp\Qr\QrMessage;
use App\Modules\WhatsApp\Qr\QrSender;
use App\Modules\WhatsApp\Qr\SendGuard;
use App\Modules\WhatsApp\Qr\WahaException;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * Envio de uma mensagem. A linha é gravada antes de falar com a Meta e tem o identificador criado na tela: clicar duas
 * vezes não envia duas. Sem resposta da Meta, a mensagem fica `UNCONFIRMED` e **não é repetida sozinha**: o cliente pode
 * tê-la recebido.
 */
class SendService
{
    public const MAX_TEXT = 4096;

    /** Legenda de foto, vídeo e documento. */
    public const MAX_CAPTION = 1024;

    /** Reação enviada, pelo ID que a Meta deu a ela: a situação que chega depois não é de uma mensagem. */
    public const REACTION = 'whatsapp:reaction:';

    /** A Meta recusa reação a mensagem mais antiga. */
    private const REACTION_DAYS = 30;

    public function __construct(
        private ConnectionService $connections,
        private WhatsAppAccess $access,
        private StorageService $storage,
        private PlanLimitsService $limits,
        private EngineClient $engine,
        private RateLimitService $rate,
        private TemplatesService $templates,
        private DocumentsService $documents,
    ) {}

    /** Na conexão oficial, só mensagem do cliente recebida ao vivo abre as 24 horas para escrever livremente. */
    public static function windowEndsAt(WhatsAppConversation $c): ?Carbon
    {
        if ($c->chatId !== null) {
            // QR Code não tem janela de 24 horas nem espera a pessoa escrever (29/12/2026). O prazo à frente é para as telas e os
            // aplicativos instalados, que leem este campo.
            return Carbon::now()->addDays(30);
        }
        $end = $c->lastInboundAt?->copy()->addHours(24);

        return $end?->isFuture() ? $end : null;
    }

    // ---------------------------------------------------------------- o que a pessoa envia

    /** @param array{clientId: string, body: string, replyToId?: ?string, quickReplyId?: ?string, mentions?: list<array{id: string, name: string}>} $b */
    public function text(string $conversationId, array $b): WhatsAppMessage
    {
        $conversation = $this->open($conversationId);
        $attachment = empty($b['quickReplyId']) ? null : MessageTemplate::query()->where('id', $b['quickReplyId'])->where('kind', 'QUICK')->first()?->attachment;
        if (! is_array($attachment) || ! isset($attachment['key'])) {
            return $this->plain($conversation, $b);
        }
        $file = OutgoingFile::from($this->storage->getBuffer((string) $attachment['key']), (string) ($attachment['name'] ?? 'arquivo'));
        if ($file->type === 'audio' && trim($b['body']) !== '') {
            // Áudio não leva legenda: o texto sai antes, na mensagem dele, com a citação. Tentar de novo não repete nenhum dos dois.
            $this->plain($conversation, ['clientId' => $b['clientId'].'-texto'] + $b);
            $b = ['clientId' => $b['clientId']];
        }

        return $this->file($conversation, $b, $file);
    }

    /** @param array{clientId: string, body: string, replyToId?: ?string, mentions?: list<array{id: string, name: string}>} $b */
    private function plain(WhatsAppConversation $conversation, array $b): WhatsAppMessage
    {
        $body = self::required($b['body'], self::MAX_TEXT);
        $extra = [];
        if ($conversation->isGroup && ! empty($b['mentions'])) {
            [$body, $extra] = GroupPeople::of($conversation)->encode($body, $b['mentions']);
        }

        return $this->deliver($conversation, $b['clientId'], ['type' => 'text', 'body' => $body] + ($extra !== [] ? ['payload' => $extra] : []) + $this->reply($conversation, $b['replyToId'] ?? null),
            static fn () => ['type' => 'text', 'text' => ['body' => $body, 'preview_url' => true]]);
    }

    /** @param array{clientId: string, body?: ?string, replyToId?: ?string} $b */
    public function attachment(string $conversationId, array $b, string $bytes, string $name): WhatsAppMessage
    {
        return $this->file($this->open($conversationId), $b, OutgoingFile::from($bytes, $name));
    }

    /**
     * Documento do Orvya que a pessoa vê. Vai uma cópia: mudar ou excluir o documento depois não muda a conversa.
     *
     * @param  array{clientId: string, documentId: string, body?: ?string, replyToId?: ?string}  $b
     */
    public function document(string $conversationId, array $b): WhatsAppMessage
    {
        $conversation = $this->open($conversationId);
        if ($existing = $this->existing($conversation->id, $b['clientId'])) {
            return $existing;
        }
        $file = $this->documents->fileToSend($b['documentId'], OutgoingFile::MAX_BYTES);

        return $this->file($conversation, $b, OutgoingFile::from($file['bytes'], $file['name'], 'documentId'));
    }

    /** @param array<string, mixed> $b */
    private function file(WhatsAppConversation $conversation, array $b, OutgoingFile $file): WhatsAppMessage
    {
        $caption = trim((string) ($b['body'] ?? ''));
        if ($caption !== '' && $file->type === 'audio') {
            throw Errors::field('body', 'O WhatsApp não aceita texto junto com áudio. Envie o texto em outra mensagem.');
        }
        if (mb_strlen($caption) > self::MAX_CAPTION) {
            throw Errors::field('body', 'O texto junto com o arquivo pode ter até '.self::MAX_CAPTION.' caracteres.');
        }

        return $this->media($conversation, (string) $b['clientId'], $file->type, $file->bytes, $file->mime, $file->name, $caption !== '' ? $caption : null, $this->reply($conversation, $b['replyToId'] ?? null));
    }

    /** Gravação do navegador, convertida para o formato da mensagem de voz. @param array{clientId: string, replyToId?: ?string} $b */
    public function voice(string $conversationId, array $b, string $bytes): WhatsAppMessage
    {
        $conversation = $this->open($conversationId);
        $ogg = $this->engine->binary('/v1/audio/voice', ['fileBase64' => base64_encode($bytes)], 60);

        return $this->media($conversation, $b['clientId'], 'voice', $ogg, 'audio/ogg', 'mensagem-de-voz.ogg', null, $this->reply($conversation, $b['replyToId'] ?? null));
    }

    /** @param array{clientId: string, templateId: string, values: array<string, string>} $b */
    public function template(string $conversationId, array $b): WhatsAppMessage
    {
        $conversation = $this->open($conversationId, false);
        $t = WhatsAppTemplate::query()->where('id', $b['templateId'])->where('connectionId', $conversation->connectionId)->where('status', 'APPROVED')->first()
            ?? throw Errors::field('templateId', 'Escolha um modelo aprovado deste número.');
        [$text, $payload] = $this->templates->compose($t, $b['values']);

        return $this->deliver($conversation, $b['clientId'], ['type' => 'template', 'body' => $text, 'payload' => ['template' => $t->name]], static fn () => ['type' => 'template', 'template' => $payload], window: false);
    }

    /**
     * Encaminha uma mensagem de uma conversa que a pessoa atende para outra. Sai como mensagem nova: a API da Meta não tem a
     * marca "Encaminhada" para quem recebe, então ela só aparece no Orvya. Com `again`, a recusada sai de novo na mesma conversa,
     * como era: com a citação e as pessoas marcadas.
     *
     * @param  array{clientId: string, messageId: string, again?: bool}  $b
     */
    public function forward(string $conversationId, array $b): WhatsAppMessage
    {
        $conversation = $this->open($conversationId);
        if ($existing = $this->existing($conversation->id, $b['clientId'])) {
            return $existing;
        }
        $m = WhatsAppMessage::query()->where('id', $b['messageId'])->first() ?? throw Errors::notFound('Mensagem não encontrada.');
        $this->access->conversation($m->conversationId);
        $refused = static fn () => Errors::rule('WHATSAPP_FORWARD_UNAVAILABLE', 'Esta mensagem não pode ser encaminhada.');
        if ($m->revokedAt !== null) {
            throw $refused();
        }
        $payload = (array) $m->payload;
        $again = ! empty($b['again']);
        // Sem confirmação, o cliente pode tê-la recebido: só a recusada sai de novo. O modelo é preenchido outra vez.
        if ($again && ($m->status !== 'FAILED' || $m->type === 'template' || $m->conversationId !== $conversation->id)) {
            throw Errors::rule('WHATSAPP_RESEND_UNAVAILABLE', 'Esta mensagem não pode ser enviada de novo.');
        }
        $mark = $again ? [] : ['forwarded' => true];
        $extra = $again ? array_filter(['payload' => $payload, 'replyToWamid' => $m->replyToWamid]) : ['payload' => $mark];
        if (in_array($m->type, MessageParser::MEDIA, true)) {
            if ($m->mediaStatus !== 'READY' || ! $m->mediaKey) {
                throw Errors::rule('WHATSAPP_FORWARD_UNAVAILABLE', 'O arquivo desta mensagem não está disponível para encaminhar.');
            }
            if ((int) $m->mediaSize > OutgoingFile::MAX_BYTES) {
                throw Errors::field('messageId', 'O arquivo passa de 25 MB.');
            }
            $bytes = $this->storage->getBuffer($m->mediaKey);
            $name = $m->mediaName ?? MediaService::fallbackName($m);
            [$type, $mime] = [$m->type, (string) $m->mediaMime];
            if ($type === 'document') {
                // O cliente pode ter mandado um tipo que a Meta não aceita de volta: a conferência é a do envio comum.
                $file = OutgoingFile::from($bytes, $name, 'messageId');
                [$type, $mime, $name] = [$file->type, $file->mime, $file->name];
            }
            $caption = in_array($type, ['image', 'video', 'document'], true) ? mb_substr(trim((string) $m->body), 0, self::MAX_CAPTION) : '';

            return $this->media($conversation, $b['clientId'], $type, $bytes, $mime, $name, $caption !== '' ? $caption : null, $extra);
        }
        if ($m->type === 'location' && isset($payload['latitude'], $payload['longitude'])) {
            $place = ['latitude' => $payload['latitude'], 'longitude' => $payload['longitude']] + ($m->body ? ['name' => mb_substr($m->body, 0, 1000)] : []);

            return $this->deliver($conversation, $b['clientId'], ['type' => 'location', 'body' => $m->body, 'payload' => $mark + $payload] + $extra, static fn () => ['type' => 'location', 'location' => $place]);
        }
        if ($m->type === 'contacts') {
            $cards = array_values(array_map(static fn ($c) => [
                'name' => ['formatted_name' => $c['name'], 'first_name' => $c['name']],
                'phones' => array_map(static fn ($p) => ['phone' => $p, 'type' => 'CELL'], (array) ($c['phones'] ?? [])),
            ], array_filter((array) ($payload['contacts'] ?? []), static fn ($c) => is_array($c) && ($c['name'] ?? '') !== '')));
            if ($cards === []) {
                throw $refused();
            }

            return $this->deliver($conversation, $b['clientId'], ['type' => 'contacts', 'body' => $m->body, 'payload' => $mark + $payload] + $extra, static fn () => ['type' => 'contacts', 'contacts' => $cards]);
        }
        if (! in_array($m->type, ['text', 'template'], true) || trim((string) $m->body) === '') {
            throw $refused();
        }
        $body = self::required((string) ($again ? $m->body : InboundService::readable(WhatsAppConversation::query()->where('id', $m->conversationId)->firstOrFail(), $m)), self::MAX_TEXT);

        return $this->deliver($conversation, $b['clientId'], ['type' => 'text', 'body' => $body] + $extra, static fn () => ['type' => 'text', 'text' => ['body' => $body, 'preview_url' => true]]);
    }

    /** Reação do escritório a uma mensagem: uma por mensagem, e o emoji vazio a tira. Não conta como resposta. */
    public function react(string $messageId, string $emoji): WhatsAppMessage
    {
        $m = WhatsAppMessage::query()->where('id', $messageId)->first() ?? throw Errors::notFound('Mensagem não encontrada.');
        $conversation = $this->open($m->conversationId);
        if ($m->wamid === null || $m->revokedAt !== null || $m->status === 'FAILED') {
            throw Errors::rule('WHATSAPP_REACTION_UNAVAILABLE', 'Não dá para reagir a esta mensagem.');
        }
        if ($m->sentAt->lt(Carbon::now()->subDays(self::REACTION_DAYS))) {
            throw Errors::rule('WHATSAPP_REACTION_UNAVAILABLE', 'O WhatsApp só aceita reação a mensagens dos últimos '.self::REACTION_DAYS.' dias.');
        }
        $connection = $this->sendable($conversation);
        if ($connection->mode === 'QR') {
            try {
                $reactionId = app(QrConnection::class)->client($connection)->react(QrMessage::fullId($m, $conversation), $emoji);
            } catch (WahaException $e) {
                throw $e->toAppError();
            }
            if ($reactionId !== null) {
                Cache::put(self::REACTION.QrMessage::wamid($connection->id, $reactionId), $m->id, 3 * 86400);
            }

            return $this->reacted($connection, $m, $emoji);
        }
        $to = $conversation->waId !== null ? ['to' => $conversation->waId] : ['recipient' => $conversation->bsuid];
        $sent = $this->guarded($connection, fn () => $this->connections->client($connection)->message($connection->phoneNumberId, $to + ['type' => 'reaction', 'reaction' => ['message_id' => $m->wamid, 'emoji' => $emoji]]));
        Cache::put(self::REACTION.$sent['wamid'], $m->id, 3 * 86400);

        return $this->reacted($connection, $m, $emoji);
    }

    private function reacted(WhatsAppConnection $connection, WhatsAppMessage $m, string $emoji): WhatsAppMessage
    {
        $m = self::setReaction($m->id, 'out', $emoji) ?? $m;
        $this->access->changed($connection, $m->conversationId);

        return $m;
    }

    /** Grava a reação de um lado (`in`, o cliente; `out`, o escritório) sem perder a do outro, que pode chegar junto. */
    public static function setReaction(string $messageId, string $side, string $emoji, ?string $person = null): ?WhatsAppMessage
    {
        return Db::tx(static function () use ($messageId, $side, $emoji, $person) {
            $m = WhatsAppMessage::query()->where('id', $messageId)->lockForUpdate()->first();
            if ($m) {
                $all = (array) $m->reactions;
                $emoji = mb_substr($emoji, 0, 16);
                if ($person !== null) {
                    // Em grupo, cada pessoa tem a sua: `in` fica com a mais recente, para os aplicativos já instalados.
                    $people = (array) ($all['people'] ?? []);
                    unset($people[$person]);
                    $people = array_filter($people + [$person => $emoji]);
                    $all['people'] = $people;
                    $emoji = $people === [] ? '' : (string) end($people);
                }
                $reactions = array_filter(array_merge($all, [$side => $emoji]));
                $m->update(['reactions' => $reactions === [] ? new \stdClass : $reactions]);
            }

            return $m;
        });
    }

    /** Resposta automática do Orvya IA. `$stillValid` é conferido com a conversa travada: se alguém respondeu, não sai. */
    public function automatic(WhatsAppConversation $conversation, string $clientId, string $text, callable $stillValid): ?WhatsAppMessage
    {
        $body = mb_substr(trim($text), 0, self::MAX_TEXT);

        return $body === '' ? null : $this->deliver($conversation, $clientId, ['type' => 'text', 'body' => $body], static fn () => ['type' => 'text', 'text' => ['body' => $body]], 'AI', $stillValid);
    }

    // ---------------------------------------------------------------- envio

    /** @param array<string, mixed> $extra */
    private function media(WhatsAppConversation $conversation, string $clientId, string $type, string $bytes, string $mime, string $name, ?string $caption, array $extra): WhatsAppMessage
    {
        if ($existing = $this->existing($conversation->id, $clientId)) {
            return $existing;
        }
        $connection = $this->sendable($conversation);
        $key = $this->storage->key($conversation->tenantId, 'whatsapp/'.$conversation->id, $name);
        $this->limits->addStorage(strlen($bytes), $conversation->tenantId);
        try {
            $this->storage->put($key, $bytes, $mime);
            $metaId = $connection->mode === 'QR' ? null : $this->guarded($connection, fn () => $this->connections->client($connection)->upload($connection->phoneNumberId, $bytes, $mime, $name));
            $message = $this->deliver($conversation, $clientId, $extra + ['type' => $type, 'body' => $caption, 'mediaKey' => $key, 'mediaMime' => $mime, 'mediaName' => $type === 'document' ? $name : null, 'mediaSize' => strlen($bytes), 'mediaStatus' => 'READY'], static function () use ($type, $metaId, $caption, $name) {
                $kind = $type === 'voice' ? 'audio' : $type;

                return ['type' => $kind, $kind => array_filter(['id' => $metaId, 'caption' => $caption, 'filename' => $type === 'document' ? $name : null, 'voice' => $type === 'voice' ? true : null], static fn ($v) => $v !== null)];
            });
        } catch (Throwable $e) {
            $this->discard($conversation->tenantId, $key, strlen($bytes));
            throw $e;
        }
        if ($message->mediaKey !== $key) {
            $this->discard($conversation->tenantId, $key, strlen($bytes));
        }

        return $message;
    }

    private function discard(string $tenantId, string $key, int $size): void
    {
        try {
            $this->storage->remove($key);
            $this->limits->addStorage(-$size, $tenantId);
        } catch (Throwable $e) {
            Log::warning('[WhatsApp] Arquivo não descartado: '.$e->getMessage());
        }
    }

    /**
     * @param  array<string, mixed>  $data  colunas da mensagem
     * @param  callable(): array<string, mixed>  $payload  corpo para a Meta
     */
    private function deliver(WhatsAppConversation $conversation, string $clientId, array $data, callable $payload, string $origin = 'OFFICE', ?callable $stillValid = null, bool $window = true): ?WhatsAppMessage
    {
        $connection = $this->sendable($conversation);
        $userId = $origin === 'OFFICE' ? Ctx::userId() : null;
        [$message, $created, $conversation] = Db::tx(function () use ($connection, $conversation, $clientId, $data, $origin, $stillValid, $window, $userId) {
            $row = WhatsAppConversation::query()->where('id', $conversation->id)->lockForUpdate()->firstOrFail();
            if ($existing = $this->existing($row->id, $clientId)) {
                return [$existing, false, $row];
            }
            if ($stillValid && ! $stillValid($row)) {
                return [null, false, $row];
            }
            if ($window && ! self::windowEndsAt($row)) {
                throw self::closed();
            }
            if ($connection->mode === 'QR') {
                app(SendGuard::class)->check($connection, $row, (string) $data['type'], $data['body'] ?? null);
            }
            $message = WhatsAppMessage::query()->create($data + [
                'tenantId' => $row->tenantId, 'conversationId' => $row->id, 'clientId' => $clientId, 'direction' => 'OUT', 'origin' => $origin,
                'status' => 'SENDING', 'sentById' => $userId, 'sentAt' => Carbon::now(),
            ]);
            if ($row->status === 'CLOSED') {
                ConversationLog::add($row, ConversationLog::REOPENED, [], $userId);
            }
            $row->update(InboundService::touch($row, $message) + ['unreadCount' => 0, 'status' => 'OPEN'] + ($origin === 'OFFICE' ? [
                // Quem responde primeiro assume a conversa, e o Orvya IA para.
                'aiState' => 'HUMAN', 'handoffReason' => null, 'handoffAt' => null, 'assignedToId' => $row->assignedToId ?? $userId,
            ] : []));

            return [$message, true, $row];
        });
        if (! $created) {
            return $message;
        }
        if ($connection->mode === 'QR') {
            // Sai pela fila do número, uma por vez e com intervalo ({@see QrSender}).
            app(QrSender::class)->queue($connection);
            $this->access->changed($connection, $conversation->id);

            return $message;
        }
        $to = $conversation->waId !== null ? ['to' => $conversation->waId] : ['recipient' => $conversation->bsuid];
        $context = $message->replyToWamid ? ['context' => ['message_id' => $message->replyToWamid]] : [];
        try {
            $sent = $this->connections->client($connection)->message($connection->phoneNumberId, $to + $context + $payload());
            // O eco do próprio envio, se chegou antes desta resposta, dá lugar à linha da tela.
            WhatsAppMessage::query()->where('wamid', $sent['wamid'])->where('id', '<>', $message->id)->delete();
            $message->update(['wamid' => $sent['wamid'], 'status' => 'SENT']);
        } catch (MetaException $e) {
            Log::warning("[WhatsApp] Mensagem {$message->id} não enviada: ".$e->getMessage());
            $message->update($e->unconfirmed
                ? ['status' => 'UNCONFIRMED', 'errorText' => 'A Meta não confirmou o envio. Confira no celular antes de mandar de novo.']
                : ['status' => 'FAILED', 'errorCode' => $e->metaCode, 'errorText' => $e->userMessage()]);
            $this->connections->observe($connection, $e->metaCode, $e->revoked());
        } catch (Throwable $e) {
            $message->update(['status' => 'FAILED', 'errorText' => 'Não foi possível enviar. Tente de novo.']);
            $this->access->changed($connection, $conversation->id);
            throw $e;
        }
        $this->access->changed($connection, $conversation->id);

        return $message;
    }

    /**
     * @template T
     *
     * @param  callable(): T  $call
     * @return T
     */
    private function guarded(WhatsAppConnection $connection, callable $call): mixed
    {
        try {
            return $call();
        } catch (MetaException $e) {
            $this->connections->observe($connection, $e->metaCode, $e->revoked());
            throw $e->toAppError();
        }
    }

    /** Processo que caiu no meio do envio: não se sabe se saiu. */
    public function expireStuck(): void
    {
        $stuck = static fn () => WhatsAppMessage::admin()->where('status', 'SENDING')->where('createdAt', '<', Carbon::now()->subMinutes(QrSender::MAX_WAIT_MINUTES));
        // No QR Code, sem `wamid` a mensagem ainda estava na fila do número: não saiu.
        $waiting = static fn () => $stuck()->whereNull('wamid')->whereIn('conversationId', WhatsAppConversation::admin()->whereNotNull('chatId')->select('id'));
        $this->expire($waiting, ['status' => 'FAILED', 'errorText' => 'A mensagem esperou demais na fila e não saiu. Envie de novo.']);
        $this->expire($stuck, ['status' => 'UNCONFIRMED', 'errorText' => 'O WhatsApp não confirmou o envio. Confira no celular antes de mandar de novo.']);
    }

    /** @param callable $stuck a consulta das mensagens paradas @param array<string, string> $change */
    private function expire(callable $stuck, array $change): void
    {
        foreach ($stuck()->get(['id', 'tenantId', 'conversationId']) as $m) {
            // Confere de novo ao gravar: o envio pode ter andado depois da leitura.
            if (! $stuck()->where('id', $m->id)->update($change)) {
                continue;
            }
            try {
                Ctx::runAsTenant($m->tenantId, function () use ($m) {
                    $conversation = WhatsAppConversation::query()->where('id', $m->conversationId)->firstOrFail();
                    $connection = WhatsAppConnection::query()->where('id', $conversation->connectionId)->firstOrFail();
                    app(ConversationLog::class)->unsent($connection, $m->id);
                    $this->access->changed($connection, $conversation->id);
                });
            } catch (Throwable $e) {
                Log::warning("[WhatsApp] Falha da mensagem {$m->id} não avisada: ".$e->getMessage());
            }
        }
    }

    // ---------------------------------------------------------------- conferências

    private function open(string $conversationId, bool $window = true): WhatsAppConversation
    {
        $this->rate->hit('whatsapp:send:'.Ctx::userId(), 60, 60);
        $conversation = $this->access->conversation($conversationId);
        if ($window && ! self::windowEndsAt($conversation)) {
            throw self::closed();
        }

        return $conversation;
    }

    private static function closed(): AppError
    {
        return Errors::rule('WHATSAPP_WINDOW_CLOSED', (string) MetaException::describe(131047));
    }

    private function sendable(WhatsAppConversation $conversation): WhatsAppConnection
    {
        if ($conversation->blockedAt !== null) {
            throw Errors::rule('WHATSAPP_BLOCKED', 'Este contato está bloqueado. Desbloqueie para enviar mensagens.');
        }
        if ($conversation->isGroup) {
            GroupsService::assertCanSend($conversation);
        }
        $c = WhatsAppConnection::query()->where('id', $conversation->connectionId)->firstOrFail();
        if ($c->suspended) {
            throw Errors::planLimit('Este número passou do limite do plano: ele continua recebendo, mas não envia. Um administrador pode mudar de plano ou desconectar outro número.', ['limit' => 'whatsappNumbers']);
        }
        if ($c->status !== 'ACTIVE') {
            throw Errors::conflict('WHATSAPP_RECONNECT_REQUIRED', 'Este número está desconectado. Um administrador precisa conectá-lo de novo em Configurações › Integrações › WhatsApp.');
        }
        if ($c->mode === 'CLOUD' && $c->pinEnc === null) {
            throw Errors::conflict('WHATSAPP_PIN_REQUIRED', 'Falta ativar este número: um administrador precisa informar o PIN em Configurações › Integrações › WhatsApp.');
        }

        return $c;
    }

    private function existing(string $conversationId, string $clientId): ?WhatsAppMessage
    {
        return WhatsAppMessage::query()->where('conversationId', $conversationId)->where('clientId', $clientId)->first();
    }

    /** @return array{replyToWamid?: string} */
    private function reply(WhatsAppConversation $conversation, ?string $messageId): array
    {
        $wamid = $messageId ? WhatsAppMessage::query()->where('id', $messageId)->where('conversationId', $conversation->id)->value('wamid') : null;

        return $wamid ? ['replyToWamid' => $wamid] : [];
    }

    private static function required(string $body, int $max): string
    {
        $body = trim($body);
        if ($body === '') {
            throw Errors::field('body', 'Escreva a mensagem.');
        }
        if (mb_strlen($body) > $max) {
            throw Errors::field('body', "A mensagem pode ter até $max caracteres.");
        }

        return $body;
    }
}
