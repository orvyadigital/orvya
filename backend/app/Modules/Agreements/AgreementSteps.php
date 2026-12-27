<?php

namespace App\Modules\Agreements;

use App\Core\Context\MemberCtx;
use App\Core\Errors\AppError;
use App\Core\Jobs\JobsService;
use App\Core\Shared\Permissions;
use App\Models\Agreement;
use App\Models\AgreementSettings;
use App\Models\Matter;
use App\Models\Membership;
use App\Models\OdsignEnvelope;
use App\Modules\Activities\ActivityUtils;
use App\Modules\Alerts\AlertsService;
use App\Modules\Odsign\OdsignEnvelopesService;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * O que o servidor faz depois da confirmação, uma etapa de cada vez, em segundo plano. Cada etapa grava o que produziu; a
 * repetição (aviso em dobro, fila, falha no meio) pula o que está pronto e continua de onde parou.
 */
class AgreementSteps
{
    public const JOB = 'agreements.advance';

    public const CRON = 'agreements.resume';

    /** Minutos até a próxima tentativa, por falhas seguidas. */
    private const RETRY_MINUTES = [2, 5, 15, 30, 60, 180];

    /** Falhas seguidas até avisar a equipe. */
    public const FAILURES_TO_WARN = 3;

    private const LOCK_SECONDS = 1800;

    public function __construct(private AgreementDocument $document, private OdsignEnvelopesService $envelopes, private AgreementTask $task, private AgreementSlips $slips, private AgreementPayments $payments, private AgreementEvents $events, private AlertsService $alerts) {}

    /** Situação final do envelope vista por qualquer caminho do ODSign: segue o acordo dele, se houver. */
    public static function envelopeClosed(OdsignEnvelope $e): void
    {
        $id = Agreement::admin()->where('tenantId', $e->tenantId)->where('envelopeId', $e->id)->whereIn('status', ['AWAITING_SIGNATURE', 'SIGNED'])->value('id');
        if ($id) {
            app(JobsService::class)->enqueue(self::JOB, ['id' => $id, '__tenantId' => $e->tenantId]);
        }
    }

    /** Retoma o que parou e o que nenhum aviso trouxe. */
    public function resume(): void
    {
        $now = Carbon::now();
        $ids = Agreement::admin()->where(static fn ($q) => $q->whereNull('retryAt')->orWhere('retryAt', '<=', $now))
            ->whereIn('status', AgreementMatters::ACTIVE)->orderBy('id')->pluck('id');
        foreach ($ids as $id) {
            $this->advance($id);
        }
    }

    public function advance(string $id): void
    {
        $settings = AgreementSettingsService::forTenant((string) Agreement::admin()->where('id', $id)->value('tenantId'));
        if (! $settings) {
            return;
        }
        $lock = Cache::lock("agreements:advance:$id", self::LOCK_SECONDS);
        if (! $lock->get()) {
            return;
        }
        try {
            AgreementActor::run($settings, function () use ($id, $settings) {
                $a = Agreement::query()->with(['installments', 'matter', 'contact'])->findOrFail($id);
                $step = 'start';
                try {
                    $this->run($a, $settings, $step);
                    if ($a->failedStep !== null) {
                        $a->update(['failedStep' => null, 'failures' => 0, 'retryAt' => null]);
                    }
                } catch (Throwable $e) {
                    $this->failed($a, $settings, $step, $e);
                }
            });
        } finally {
            $lock->release();
        }
    }

    private function run(Agreement $a, AgreementSettings $settings, string &$step): void
    {
        // Com a chave geral desligada nada novo é criado: o que está no meio espera ela voltar.
        if ($a->status === 'PREPARING' && self::late($a)) {
            $step = 'envelope';
            $found = $this->document->find($a);
            $this->events->change($a, $settings, $found ? ['envelopeId' => $found, 'status' => 'AWAITING_SIGNATURE'] : ['status' => 'EXPIRED'], $found ? null : 'acordo_expirado');
        } elseif ($a->status === 'PREPARING' && $settings->writesEnabled) {
            $this->prepare($a, $settings, $step);
        }
        if ($a->status === 'AWAITING_SIGNATURE') {
            $step = 'signature';
            $this->followSignature($a, $settings);
        }
        if ($a->status === 'SIGNED') {
            if ($settings->writesEnabled) {
                $this->fulfill($a, $settings, $step);
            }
            $step = 'payments';
            $this->payments->sync($a, $settings);
        }
    }

    /** Depois da assinatura: guarda o PDF assinado, abre as tarefas, emite os boletos e junta tudo nas tarefas. */
    private function fulfill(Agreement $a, AgreementSettings $settings, string &$step): void
    {
        $step = 'signed-file';
        if ($a->signedDocumentId === null) {
            $id = $this->document->signed($a) ?? throw new AppError(503, 'AGREEMENT_SIGNED_FILE_PENDING', 'O PDF assinado ainda não chegou.');
            $a->update(['signedDocumentId' => $id]);
        }
        $step = 'task';
        if ($a->activityId === null) {
            $this->task->create($a, $settings);
        }
        if ($a->protocolActivityId === null) {
            $this->task->createProtocol($a, $settings);
            $this->warnTeam($a, 'Acordo assinado pelo WhatsApp', 'Falta protocolar o acordo no processo: a tarefa é para o dia da assinatura e traz o PDF assinado.', "agreement-signed:{$a->id}");
        }
        if ($a->attachedAt === null) {
            $this->task->attach($a, $a->signedDocumentId, 'signed', AgreementDocument::title($a).'-ODSign.pdf');
            $a->update(['attachedAt' => Carbon::now()]);
        }
        if ($a->protocolAttachedAt === null) {
            $this->task->attachToProtocol($a, $a->signedDocumentId, 'signed', AgreementDocument::title($a).'-ODSign.pdf');
            $a->update(['protocolAttachedAt' => Carbon::now()]);
        }
        $step = 'charges';
        $this->slips->issue($a, $settings);
        $step = 'slips';
        if ($a->slipsDocumentId === null && $a->installments->contains('status', 'PENDING')) {
            $this->events->change($a, $settings, ['slipsDocumentId' => $this->slips->pdf($a, $settings)], 'boletos_prontos');
        }
        if ($a->slipsDocumentId !== null && $a->slipsAttachedAt === null) {
            $this->task->attach($a, $a->slipsDocumentId, 'slips', AgreementSlips::fileName($a));
            $a->update(['slipsAttachedAt' => Carbon::now()]);
        }
        if ($a->slipsDocumentId !== null && $a->protocolSlipsAttachedAt === null) {
            $this->task->attachToProtocol($a, $a->slipsDocumentId, 'slips', AgreementSlips::fileName($a));
            $a->update(['protocolSlipsAttachedAt' => Carbon::now()]);
        }
    }

    private function prepare(Agreement $a, AgreementSettings $settings, string &$step): void
    {
        $step = 'term';
        if ($a->documentId === null) {
            $a->update(['documentId' => $this->document->generate($a, $settings)]);
        }
        $step = 'envelope';
        if ($a->envelopeId === null) {
            $a->update(['envelopeId' => $this->document->send($a)]);
        }
        $a->update(['status' => 'AWAITING_SIGNATURE']);
    }

    /** O estado do envelope manda. Sem assinatura até o primeiro vencimento, o termo perde o sentido e é anulado. */
    private function followSignature(Agreement $a, AgreementSettings $settings): void
    {
        $envelope = OdsignEnvelope::query()->findOrFail($a->envelopeId);
        if (in_array($envelope->status, ['created', 'sent', 'delivered', 'correct'], true) && self::late($a)) {
            // Se a pessoa assinou agora há pouco, o ODSign recusa a anulação, e a próxima conferência traz a conclusão.
            $this->envelopes->void($envelope->id, 'O primeiro vencimento do acordo passou sem a assinatura.');
            $this->events->change($a, $settings, ['status' => 'EXPIRED'], 'acordo_expirado');

            return;
        }
        [$status, $event] = match ($envelope->status) {
            'completed' => ['SIGNED', 'acordo_assinado'], 'declined' => ['DECLINED', 'acordo_recusado'], 'expired' => ['EXPIRED', 'acordo_expirado'],
            // Anulado pela equipe: foi ela que decidiu, e a situação do acordo mostra.
            'voided' => ['CANCELED', null],
            default => [null, null],
        };
        if ($status !== null) {
            $this->events->change($a, $settings, ['status' => $status] + ($status === 'SIGNED' ? ['signedAt' => $envelope->completedAt ?? Carbon::now()] : []), $event);
        }
    }

    private static function late(Agreement $a): bool
    {
        return (string) ActivityUtils::isoOf($a->installments->min('dueDate')) <= ActivityUtils::spToday();
    }

    private function failed(Agreement $a, AgreementSettings $settings, string $step, Throwable $e): void
    {
        $failures = $a->failedStep === $step ? $a->failures + 1 : 1;
        $minutes = self::RETRY_MINUTES[min($failures, count(self::RETRY_MINUTES)) - 1];
        $a->update(['failedStep' => $step, 'failures' => $failures, 'retryAt' => Carbon::now()->addMinutes($step === 'charges' ? max($minutes, AgreementSlips::UNCERTAIN_MINUTES + 1) : $minutes)]);
        // Só o código: a mensagem pode citar dado do cadastro.
        Log::warning("Acordo {$a->id} parou em $step: ".($e instanceof AppError ? $e->errorCode : $e::class.' em '.basename($e->getFile()).':'.$e->getLine()));
        if ($failures === self::FAILURES_TO_WARN) {
            if (in_array($step, ['charges', 'slips'], true)) {
                $this->events->agreement($a, $settings, 'boletos_falharam');
            }
            $this->warnTeam($a, 'Acordo pelo WhatsApp parado', match ($step) {
                'term' => 'O termo não pôde ser gerado pelo modelo do escritório.',
                'envelope', 'signature' => 'O envio para assinatura não foi concluído.',
                'charges', 'slips' => 'Os boletos do acordo assinado não foram concluídos.',
                default => 'O registro do acordo assinado não foi concluído.',
            }.($e instanceof AppError && $e->status < 500 ? ' Motivo: '.$e->getMessage() : '').' O Orvya continua tentando.', "agreement-stuck:{$a->id}:$step");
        }
    }

    /** Aviso no Orvya à pessoa ou à equipe responsável pelos acordos e aos administradores que veem o processo. */
    public function warnTeam(Agreement $a, string $title, string $body, string $dedupeKey): void
    {
        self::warn($this->alerts, $a->tenantId, $a->matter, $title, $body, $dedupeKey);
    }

    public static function warn(AlertsService $alerts, string $tenantId, Matter $matter, string $title, string $body, string $dedupeKey): void
    {
        $settings = AgreementSettingsService::forTenant($tenantId);
        $responsible = $settings ? AgreementSettingsService::responsibleUsers($settings) : [];
        $users = Membership::admin()->where('tenantId', $tenantId)->where('status', 'ACTIVE')->where('isCustomerPortal', false)
            ->where(static fn ($q) => $q->where('isAdmin', true)->orWhereIn('userId', $responsible))->get()
            ->filter(static fn (Membership $m) => Permissions::canViewMatter(MemberCtx::from($m, []), $matter))->pluck('userId')->all();
        $alerts->notify($users, ['tenantId' => $tenantId, 'category' => 'LAWSUIT', 'title' => $title, 'body' => $body, 'link' => "/app/matters/{$matter->id}", 'matterId' => $matter->id, 'dedupeKey' => $dedupeKey]);
    }
}
