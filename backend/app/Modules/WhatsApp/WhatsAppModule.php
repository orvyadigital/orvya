<?php

namespace App\Modules\WhatsApp;

use App\Core\Jobs\JobHandle;
use App\Core\Jobs\JobsService;
use App\Models\WhatsAppConnection;
use App\Modules\Tenants\PlanLimitsService;
use App\Modules\WhatsApp\Qr\QrConnection;
use App\Modules\WhatsApp\Qr\QrGroups;
use App\Modules\WhatsApp\Qr\QrHistory;
use App\Modules\WhatsApp\Qr\QrSender;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\ServiceProvider;
use Throwable;

/** Jobs do WhatsApp no CRM: eventos da Meta, importação, arquivos, transcrição, resposta automática e conferências. */
class WhatsAppModule extends ServiceProvider
{
    public function boot(): void
    {
        $jobs = $this->app->make(JobsService::class);
        $make = fn (string $class) => $this->app->make($class);
        $jobs->register(WebhookService::JOB, static fn (array $d, JobHandle $job) => $make(WebhookService::class)->process((string) $d['id'], $job));
        $jobs->register(ConnectionService::JOB_START, static fn (array $d) => $make(ConnectionService::class)->start((string) $d['id']));
        $jobs->register(ReminderTemplates::JOB, static fn (array $d) => $make(ReminderTemplates::class)->submit((string) $d['id']));
        $jobs->register(MediaService::JOB, static fn (array $d, JobHandle $job) => $make(MediaService::class)->download((string) $d['id'], $job));
        $jobs->register(MediaService::JOB_REMOVE, static fn (array $d) => $make(MediaService::class)->remove((array) $d['keys']));
        $jobs->register(Transcriber::JOB, static fn (array $d, JobHandle $job) => $make(Transcriber::class)->run((string) $d['id'], $job));
        $jobs->register(ReplyAssistant::JOB, static fn (array $d) => $make(ReplyAssistant::class)->run((string) $d['id'], (string) $d['messageId'], (int) ($d['tries'] ?? 0)));
        $jobs->register(BrowserPush::JOB, static fn (array $d) => $make(BrowserPush::class)->run($d));
        $jobs->register(ConversationsService::JOB_READ, static fn (array $d) => $make(ConversationsService::class)->markReadOutside((string) $d['id'], (int) ($d['count'] ?? 1)));
        $jobs->register(QrSender::JOB, static fn (array $d) => $make(QrSender::class)->run((string) $d['id']));
        $jobs->register(QrHistory::JOB_IMPORT, static fn (array $d, JobHandle $job) => $make(QrHistory::class)->import($d, $job));
        $jobs->register(QrHistory::JOB_CONTACTS, static fn (array $d) => $make(QrHistory::class)->contacts((string) $d['id']));
        $jobs->register(QrHistory::JOB_PHOTO, static fn (array $d) => $make(QrHistory::class)->photo((string) $d['id']));
        $jobs->register(QrGroups::JOB, static fn (array $d) => $make(QrGroups::class)->sync((string) $d['id']));
        $jobs->register(QrConnection::JOB_REMOVE, static fn (array $d) => $make(QrConnection::class)->removeSession((string) $d['name']));
        $jobs->cron('whatsapp.qr.tick', '* * * * *', static fn () => $make(QrHistory::class)->tick());
        $jobs->cron('whatsapp.qr.check', '*/10 * * * *', static fn () => $make(QrConnection::class)->check());
        $jobs->cron('whatsapp.qr.daily', '40 4 * * *', static fn () => $make(QrHistory::class)->daily());
        $jobs->cron('whatsapp.retry', '*/10 * * * *', static function () use ($make) {
            $make(WebhookService::class)->retryStuck();
            $make(SendService::class)->expireStuck();
        });
        $jobs->cron('whatsapp.snooze', '* * * * *', static fn () => $make(ConversationSnooze::class)->wake());
        $jobs->cron('whatsapp.reminders', '50 * * * *', static fn () => $make(ReminderTemplates::class)->pending());
        // Exceção de limite que venceu ou mudança de plano que não conseguiu conferir na hora.
        $jobs->cron('whatsapp.capacity', '25 * * * *', static function () use ($make) {
            foreach (WhatsAppConnection::admin()->where('status', '<>', 'DISCONNECTED')->distinct()->pluck('tenantId') as $tenantId) {
                try {
                    $make(PlanLimitsService::class)->reconcileWhatsapp($tenantId);
                } catch (Throwable $e) {
                    Log::warning("[WhatsApp] Limite de $tenantId será conferido depois: ".$e->getMessage());
                }
            }
        });
    }
}
