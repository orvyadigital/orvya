<?php

namespace App\Modules\WhatsApp;

use App\Core\Jobs\JobHandle;
use App\Core\Jobs\JobsService;
use App\Models\WhatsAppConnection;
use App\Modules\Tenants\PlanLimitsService;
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
        $jobs->register(MediaService::JOB, static fn (array $d, JobHandle $job) => $make(MediaService::class)->download((string) $d['id'], $job));
        $jobs->register(MediaService::JOB_REMOVE, static fn (array $d) => $make(MediaService::class)->remove((array) $d['keys']));
        $jobs->register(Transcriber::JOB, static fn (array $d, JobHandle $job) => $make(Transcriber::class)->run((string) $d['id'], $job));
        $jobs->register(ReplyAssistant::JOB, static fn (array $d) => $make(ReplyAssistant::class)->run((string) $d['id'], (string) $d['messageId'], (int) ($d['tries'] ?? 0)));
        $jobs->register(BrowserPush::JOB, static fn (array $d) => $make(BrowserPush::class)->run($d));
        $jobs->register(ConversationsService::JOB_READ, static fn (array $d) => $make(ConversationsService::class)->markReadOnMeta((string) $d['id']));
        $jobs->cron('whatsapp.retry', '*/10 * * * *', static function () use ($make) {
            $make(WebhookService::class)->retryStuck();
            $make(SendService::class)->expireStuck();
        });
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
