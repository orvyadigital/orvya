<?php

namespace App\Modules\WhatsApp;

use App\Core\Context\Ctx;
use App\Core\Database\Db;
use App\Core\Errors\Errors;
use App\Core\Services\EngineClient;
use App\Core\Services\RateLimitService;
use App\Core\Services\StorageService;
use App\Models\MessageTemplate;
use App\Models\WhatsAppConnection;
use App\Models\WhatsAppConversation;
use App\Models\WhatsAppMessage;
use App\Models\WhatsAppTemplate;
use App\Modules\Tenants\PlanLimitsService;
use Illuminate\Support\Carbon;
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

    public function __construct(
        private ConnectionService $connections,
        private WhatsAppAccess $access,
        private StorageService $storage,
        private PlanLimitsService $limits,
        private EngineClient $engine,
        private RateLimitService $rate,
        private TemplatesService $templates,
    ) {}

    /** Só mensagem do cliente recebida ao vivo abre as 24 horas para escrever livremente. */
    public static function windowEndsAt(WhatsAppConversation $c): ?Carbon
    {
        $end = $c->lastInboundAt?->copy()->addHours(24);

        return $end?->isFuture() ? $end : null;
    }

    // ---------------------------------------------------------------- o que a pessoa envia

    /** @param array{clientId: string, body: string, replyToId?: ?string, quickReplyId?: ?string} $b */
    public function text(string $conversationId, array $b): WhatsAppMessage
    {
        $conversation = $this->open($conversationId);
        $attachment = empty($b['quickReplyId']) ? null : MessageTemplate::query()->where('id', $b['quickReplyId'])->where('kind', 'QUICK')->first()?->attachment;
        if (is_array($attachment) && isset($attachment['key'])) {
            return $this->file($conversation, $b, OutgoingFile::from($this->storage->getBuffer((string) $attachment['key']), (string) ($attachment['name'] ?? 'arquivo')));
        }
        $body = self::required($b['body'], self::MAX_TEXT);

        return $this->deliver($conversation, $b['clientId'], ['type' => 'text', 'body' => $body] + $this->reply($conversation, $b['replyToId'] ?? null),
            static fn () => ['type' => 'text', 'text' => ['body' => $body, 'preview_url' => true]]);
    }

    /** @param array{clientId: string, body?: ?string, replyToId?: ?string} $b */
    public function attachment(string $conversationId, array $b, string $bytes, string $name): WhatsAppMessage
    {
        return $this->file($this->open($conversationId), $b, OutgoingFile::from($bytes, $name));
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
            $metaId = $this->guarded($connection, fn () => $this->connections->client($connection)->upload($connection->phoneNumberId, $bytes, $mime, $name));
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
        [$message, $created, $conversation] = Db::tx(function () use ($conversation, $clientId, $data, $origin, $stillValid, $window, $userId) {
            $row = WhatsAppConversation::query()->where('id', $conversation->id)->lockForUpdate()->firstOrFail();
            if ($existing = $this->existing($row->id, $clientId)) {
                return [$existing, false, $row];
            }
            if ($stillValid && ! $stillValid($row)) {
                return [null, false, $row];
            }
            if ($window && ! self::windowEndsAt($row)) {
                throw Errors::rule('WHATSAPP_WINDOW_CLOSED', (string) MetaException::describe(131047));
            }
            $message = WhatsAppMessage::query()->create($data + [
                'tenantId' => $row->tenantId, 'conversationId' => $row->id, 'clientId' => $clientId, 'direction' => 'OUT', 'origin' => $origin,
                'status' => 'SENDING', 'sentById' => $userId, 'sentAt' => Carbon::now(),
            ]);
            $row->update(InboundService::touch($row, $message) + ['unreadCount' => 0, 'status' => 'OPEN'] + ($origin === 'OFFICE' ? [
                // Quem responde primeiro assume a conversa, e o Orvya IA para.
                'aiState' => 'HUMAN', 'handoffReason' => null, 'handoffAt' => null, 'assignedToId' => $row->assignedToId ?? $userId,
            ] : []));

            return [$message, true, $row];
        });
        if (! $created) {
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
        WhatsAppMessage::admin()->where('status', 'SENDING')->where('createdAt', '<', Carbon::now()->subMinutes(10))
            ->update(['status' => 'UNCONFIRMED', 'errorText' => 'A Meta não confirmou o envio. Confira no celular antes de mandar de novo.']);
    }

    // ---------------------------------------------------------------- conferências

    private function open(string $conversationId, bool $window = true): WhatsAppConversation
    {
        $this->rate->hit('whatsapp:send:'.Ctx::userId(), 60, 60);
        $conversation = $this->access->conversation($conversationId);
        if ($window && ! self::windowEndsAt($conversation)) {
            throw Errors::rule('WHATSAPP_WINDOW_CLOSED', (string) MetaException::describe(131047));
        }

        return $conversation;
    }

    private function sendable(WhatsAppConversation $conversation): WhatsAppConnection
    {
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
