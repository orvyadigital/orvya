<?php

namespace App\Modules\WhatsApp;

use App\Core\Context\Ctx;
use App\Core\Errors\AppError;
use App\Core\Errors\Errors;
use App\Core\Jobs\JobHandle;
use App\Core\Jobs\JobsService;
use App\Core\Support\Crypto;
use App\Models\Tenant;
use App\Models\WebhookEvent;
use App\Models\WhatsAppConnection;
use App\Models\WhatsAppQrSession;
use App\Modules\WhatsApp\Qr\QrInbound;
use App\Modules\WhatsApp\Qr\WahaClient;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * Recepção dos eventos da Meta. Cada mudança vira um `WebhookEvent` do escritório dono do número, com o conteúdo cifrado
 * e apagado depois de processado; a resposta 200 sai antes do processamento. Evento de número desconhecido é descartado
 * sem ser guardado. O mesmo corpo pode chegar duas vezes (a Meta reenvia): só vale uma.
 */
class WebhookService
{
    public const PROVIDER = 'WHATSAPP';

    public const JOB = 'whatsapp.webhook.process';

    public const ATTEMPTS = 6;

    /** Começo do tipo dos eventos dos números conectados por QR Code. */
    private const QR = 'qr.';

    /** Mudanças da conta inteira, sem o número no corpo. */
    private const ACCOUNT_FIELDS = ['account_update', 'account_review_update', 'account_alerts', 'message_template_status_update', 'message_template_quality_update', 'template_category_update'];

    private const PHONE_FIELDS = ['messages', 'message_echoes', 'smb_message_echoes', 'history', 'smb_app_state_sync'];

    /** O que o endereço geral do aplicativo precisa assinar. */
    public const APP_FIELDS = [...self::ACCOUNT_FIELDS, 'messages', 'smb_message_echoes', 'history', 'smb_app_state_sync'];

    public function __construct(private WhatsAppPlatform $platform, private JobsService $jobs, private InboundService $inbound) {}

    public function challenge(string $mode, string $token, string $challenge): string
    {
        $c = $this->platform->credentials();
        if (! $c || $mode !== 'subscribe' || ! Crypto::safeEqual($c['verifyToken'], $token)) {
            throw Errors::forbidden('Conferência recusada.');
        }

        return $challenge;
    }

    /** @return array{received: bool} */
    public function receive(string $raw, string $signature): array
    {
        $c = $this->platform->credentials() ?? throw new AppError(503, 'WEBHOOK_SECRET_MISSING', 'Os eventos do WhatsApp ainda não estão configurados.');
        if (! preg_match('/^sha256=([0-9a-f]{64})$/D', strtolower(trim($signature)), $m) || ! Crypto::safeEqual(Crypto::hmac($c['appSecret'], $raw), $m[1])) {
            throw new AppError(401, 'WEBHOOK_SIGNATURE_INVALID', 'Assinatura do evento inválida.');
        }
        $payload = json_decode($raw, true);
        if (! is_array($payload) || ($payload['object'] ?? null) !== 'whatsapp_business_account') {
            return ['received' => true];
        }
        foreach ((array) ($payload['entry'] ?? []) as $entry) {
            foreach ((array) ($entry['changes'] ?? []) as $change) {
                if (is_array($change) && is_array($change['value'] ?? null)) {
                    $this->accept((string) ($entry['id'] ?? ''), (string) ($change['field'] ?? ''), $change['value'], (string) ($entry['time'] ?? ''));
                }
            }
        }

        return ['received' => true];
    }

    /** @param array<string, mixed> $value */
    private function accept(string $wabaId, string $field, array $value, string $time): void
    {
        $occurrence = '';
        if (in_array($field, self::PHONE_FIELDS, true)) {
            $phoneId = (string) ($value['metadata']['phone_number_id'] ?? $value['history'][0]['metadata']['phone_number_id'] ?? '');
            $connections = $phoneId === '' ? collect() : WhatsAppConnection::admin()->where('phoneNumberId', $phoneId)->where('status', '<>', 'DISCONNECTED')->get();
        } elseif (in_array($field, self::ACCOUNT_FIELDS, true)) {
            $waba = (string) ($value['waba_info']['waba_id'] ?? $wabaId);
            // Aviso da conta não tem id nem data no corpo: o mesmo conteúdo em outra hora é outro acontecimento. O reenvio repete a hora.
            $occurrence = $time;
            $connections = WhatsAppConnection::admin()->where('wabaId', $waba)->where('status', '<>', 'DISCONNECTED')->get();
        } else {
            return;
        }
        foreach ($connections as $connection) {
            $tenant = Tenant::admin()->where('id', $connection->tenantId)->first(['id', 'deletedAt', 'purgedAt']);
            if (! $tenant || $tenant->deletedAt || $tenant->purgedAt) {
                continue;
            }
            $this->keep($connection->id, $connection->tenantId, $field, ['field' => $field, 'value' => $value], $occurrence);
            WhatsAppConnection::admin()->where('id', $connection->id)->update(['lastWebhookAt' => Carbon::now()]);
        }
    }

    /** Guarda o evento cifrado e o põe na fila. @param array<string, mixed> $content */
    private function keep(string $ownerId, string $tenantId, string $type, array $content, string $occurrence = ''): void
    {
        $json = (string) json_encode($content, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        try {
            $event = WebhookEvent::admin()->create([
                // O dono vai no começo do externalId: "accountId" é só de conta financeira.
                'provider' => self::PROVIDER, 'externalId' => $ownerId.':'.Crypto::sha256($json.$occurrence), 'eventType' => mb_substr($type, 0, 60), 'payload' => ['enc' => Crypto::encrypt($json)],
                'scope' => 'TENANT', 'tenantId' => $tenantId, 'status' => 'RECEIVED',
            ]);
        } catch (UniqueConstraintViolationException) {
            return;
        }
        $this->enqueue($event);
    }

    /** Evento de um número do modo QR, assinado com o segredo da sessão dele. @return array{received: bool} */
    public function receiveQr(string $raw, string $signature): array
    {
        $body = json_decode($raw, true);
        $name = is_array($body) && is_string($body['session'] ?? null) ? $body['session'] : '';
        $session = $name === '' ? null : WhatsAppQrSession::admin()->where('name', $name)->first();
        // Sem dizer se a sessão existe: a recusa é a mesma da assinatura errada.
        if (! $session || ! Crypto::safeEqual(hash_hmac('sha512', $raw, Crypto::decrypt($session->secretEnc)), strtolower(trim($signature)))) {
            throw new AppError(401, 'WEBHOOK_SIGNATURE_INVALID', 'Assinatura do evento inválida.');
        }
        $tenant = Tenant::admin()->where('id', $session->tenantId)->first(['id', 'deletedAt', 'purgedAt']);
        $event = (string) ($body['event'] ?? '');
        if ($tenant && ! $tenant->deletedAt && ! $tenant->purgedAt && in_array($event, [...WahaClient::EVENTS, ...WahaClient::GROUP_EVENTS], true)) {
            $this->keep($session->id, $session->tenantId, self::QR.$event, ['id' => $body['id'] ?? null] + array_intersect_key($body, ['event' => 1, 'timestamp' => 1, 'payload' => 1, 'me' => 1]));
            if ($session->connectionId) {
                WhatsAppConnection::admin()->where('id', $session->connectionId)->update(['lastWebhookAt' => Carbon::now()]);
            }
        }

        return ['received' => true];
    }

    private function enqueue(WebhookEvent $event): void
    {
        try {
            $this->jobs->enqueue(self::JOB, ['id' => $event->id, '__tenantId' => $event->tenantId], ['jobId' => 'wa-whk-'.$event->id.'-'.$event->attempts, 'attempts' => self::ATTEMPTS, 'backoff' => ['type' => 'exponential', 'delay' => 3000]]);
        } catch (Throwable $e) {
            // A varredura (retryStuck) recolhe o que não entrou na fila.
            Log::warning("[WhatsApp] Evento {$event->id} não enfileirado: ".$e->getMessage());
        }
    }

    public function process(string $id, JobHandle $job): string
    {
        $event = WebhookEvent::admin()->where('id', $id)->where('provider', self::PROVIDER)->first();
        if (! $event || ! $event->tenantId || in_array($event->status, ['PROCESSED', 'IGNORED'], true)) {
            return 'SKIPPED';
        }
        WebhookEvent::admin()->where('id', $id)->update(['status' => 'PROCESSING', 'attempts' => $event->attempts + 1, 'lastAttemptAt' => Carbon::now()]);
        $qr = str_starts_with($event->eventType, self::QR);
        $owner = ($qr ? WhatsAppQrSession::admin() : WhatsAppConnection::admin())->where('id', strstr($event->externalId, ':', true))->where('tenantId', $event->tenantId)->first();
        $enc = $event->payload['enc'] ?? null;
        if (! $owner || ! is_string($enc)) {
            return $this->finish($id, 'IGNORED');
        }
        try {
            $data = json_decode(Crypto::decrypt($enc), true);
            $last = $job->attemptsMade >= 2;
            Ctx::runAsTenant($event->tenantId, fn () => $owner instanceof WhatsAppQrSession ? app(QrInbound::class)->handle($owner, (array) $data, $last)
                : $this->inbound->handle($owner, (string) $data['field'], (array) $data['value'], $last));

            return $this->finish($id, 'PROCESSED');
        } catch (Throwable $e) {
            // Só a classe: a mensagem de erro do banco pode trazer o texto da conversa.
            WebhookEvent::admin()->where('id', $id)->update(['status' => 'FAILED', 'error' => mb_substr($e::class, 0, 200)]);
            throw $e;
        }
    }

    private function finish(string $id, string $status): string
    {
        WebhookEvent::admin()->where('id', $id)->update(['status' => $status, 'processedAt' => Carbon::now(), 'error' => null, 'payload' => []]);

        return $status;
    }

    /** Eventos parados voltam para a fila; depois de sete dias, o conteúdo é apagado de qualquer jeito. */
    public function retryStuck(): void
    {
        $base = static fn () => WebhookEvent::admin()->where('provider', self::PROVIDER)->whereIn('status', ['RECEIVED', 'PROCESSING', 'FAILED']);
        $base()->where('receivedAt', '<', Carbon::now()->subDays(7))->update(['status' => 'IGNORED', 'payload' => [], 'processedAt' => Carbon::now()]);
        $stuck = $base()->where('attempts', '<', 24)->where('receivedAt', '<', Carbon::now()->subMinutes(10))
            ->where(static fn ($q) => $q->whereNull('lastAttemptAt')->orWhere('lastAttemptAt', '<', Carbon::now()->subMinutes(10)))->orderBy('receivedAt')->limit(200)->get();
        foreach ($stuck as $event) {
            $this->enqueue($event);
        }
    }
}
