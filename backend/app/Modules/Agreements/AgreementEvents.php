<?php

namespace App\Modules\Agreements;

use App\Core\Context\Ctx;
use App\Core\Database\Db;
use App\Core\Jobs\JobsService;
use App\Core\Support\Crypto;
use App\Models\Agreement;
use App\Models\AgreementEvent;
use App\Models\AgreementSettings;
use App\Modules\Captain\Knowledge\DocumentSource;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB as Database;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * Avisos ao atendimento sobre o que aconteceu com o acordo, com assinatura HMAC. Levam só ids: quem recebe consulta as
 * ferramentas. Cada aviso é gravado antes do envio e repetido, com o mesmo `evento_id`, por até 24 horas.
 */
class AgreementEvents
{
    public const JOB = 'agreements.notify';

    private const RETRY_MINUTES = [1, 2, 5, 10, 20, 30, 60, 120, 240];

    private const GIVE_UP_HOURS = 24;

    private const TIMEOUT = 10;

    public function __construct(private JobsService $jobs) {}

    /** Registra o aviso de um acordo, uma vez por acontecimento. Sem endereço configurado, não há aviso. */
    public function agreement(Agreement $a, AgreementSettings $settings, string $event, string $suffix = ''): void
    {
        $this->record($settings, $event, "$event:{$a->id}$suffix", $a->conversationId, $a->id, $a->matterId);
    }

    /**
     * Muda o acordo e registra o aviso juntos: um sem o outro deixaria o atendimento sem saber.
     *
     * @param  array<string, mixed>  $changes
     */
    public function change(Agreement $a, AgreementSettings $settings, array $changes, ?string $event): void
    {
        Db::tx(function () use ($a, $settings, $changes, $event) {
            $a->update($changes);
            if ($event !== null) {
                $this->agreement($a, $settings, $event);
            }
        });
    }

    public function record(AgreementSettings $settings, string $event, string $dedupeKey, string $conversationId, ?string $agreementId, string $matterId): void
    {
        if (! $settings->webhookUrl || ! $settings->webhookSecretEnc) {
            return;
        }
        $now = Carbon::now();
        $row = AgreementEvent::query()->createOrFirst(['tenantId' => $settings->tenantId, 'dedupeKey' => $dedupeKey], [
            'event' => $event, 'nextAttemptAt' => $now,
            'payload' => ['evento' => $event, 'ocorrido_em' => $now->copy()->utc()->format('Y-m-d\TH:i:s\Z'), 'conversa_uuid' => $conversationId, 'acordo_id' => $agreementId, 'processo_id' => $matterId],
        ]);
        if ($row->wasRecentlyCreated) {
            // Só depois de gravado. Se a fila não aceitar agora, a passada de cada minuto entrega.
            Database::afterCommit(fn () => rescue(fn () => $this->jobs->enqueue(self::JOB, ['id' => $row->id])));
        }
    }

    /** Envia os avisos cuja hora chegou. */
    public function deliverDue(): void
    {
        $due = AgreementEvent::admin()->where('status', 'PENDING')->where('nextAttemptAt', '<=', Carbon::now())->orderBy('nextAttemptAt')->limit(200)->get(['id', 'tenantId']);
        foreach ($due as $row) {
            Ctx::runAsTenant($row->tenantId, fn () => $this->deliver($row->id));
        }
    }

    public function deliver(string $id): void
    {
        Cache::lock("agreements:notify:$id", 60)->get(function () use ($id) {
            $row = AgreementEvent::query()->find($id);
            if ($row?->status !== 'PENDING' || $row->nextAttemptAt->isFuture()) {
                return;
            }
            $settings = AgreementSettings::query()->first();
            if (! $settings?->webhookUrl || ! $settings->webhookSecretEnc) {
                $row->update(['status' => 'GIVEN_UP']);

                return;
            }
            $body = (string) json_encode(['evento_id' => $row->id] + (array) $row->payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
            if ($this->post($settings, $row->id, $body)) {
                $row->update(['status' => 'DELIVERED', 'attempts' => $row->attempts + 1, 'deliveredAt' => Carbon::now()]);

                return;
            }
            $next = Carbon::now()->addMinutes(self::RETRY_MINUTES[min($row->attempts, count(self::RETRY_MINUTES) - 1)]);
            $row->update(['attempts' => $row->attempts + 1, 'nextAttemptAt' => $next] + ($next->gt($row->createdAt->copy()->addHours(self::GIVE_UP_HOURS)) ? ['status' => 'GIVEN_UP'] : []));
        });
    }

    private function post(AgreementSettings $settings, string $eventId, string $body): bool
    {
        try {
            $this->assertPublic((string) $settings->webhookUrl);
            $time = (string) Carbon::now()->getTimestamp();
            $response = Http::timeout(self::TIMEOUT)->connectTimeout(5)->withoutRedirecting()->withHeaders([
                'X-Orvya-Timestamp' => $time, 'X-Orvya-Signature' => hash_hmac('sha256', "$time.$body", Crypto::decrypt((string) $settings->webhookSecretEnc)),
            ])->withBody($body, 'application/json')->post((string) $settings->webhookUrl);
            if ($response->successful()) {
                return true;
            }
            Log::warning("Aviso de acordo $eventId recusado pelo atendimento: {$response->status()}");
        } catch (Throwable $e) {
            Log::warning("Aviso de acordo $eventId não entregue: ".$e::class);
        }

        return false;
    }

    /** O endereço foi conferido ao salvar, mas o nome pode ter passado a apontar para a rede interna. */
    protected function assertPublic(string $url): void
    {
        DocumentSource::assertPublicHttpUrl($url);
    }
}
