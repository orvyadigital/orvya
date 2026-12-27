<?php

namespace App\Modules\Agreements;

use App\Core\Services\AuditService;
use App\Models\Activity;
use App\Models\Agreement;
use App\Models\AgreementInstallment;
use App\Models\AgreementSettings;
use App\Models\Document;
use App\Models\OdsignEnvelope;
use App\Modules\Activities\ActivitiesService;
use App\Modules\Asaas\TenantChargeWrites;
use App\Modules\Documents\DocumentsService;
use App\Modules\Odsign\OdsignEnvelopesService;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Cache;

/**
 * Desfaz um acordo feito por engano ou em teste: cancela os boletos no provedor, exclui as tarefas, os documentos e o
 * envelope, e apaga o acordo, para o processo poder receber outro. Sem `--confirmar`, só mostra o que sairia. Repetir
 * depois de uma falha continua de onde parou.
 */
class DiscardAgreementCommand extends Command
{
    protected $signature = 'agreements:discard {agreement : Id do acordo} {--confirmar : Executa a exclusão}';

    protected $description = 'Exclui um acordo feito pelo WhatsApp, com boletos, tarefas, documentos e envelope';

    public function handle(TenantChargeWrites $charges, ActivitiesService $activities, DocumentsService $documents, OdsignEnvelopesService $envelopes, AuditService $audit): int
    {
        $a = Agreement::admin()->find((string) $this->argument('agreement'));
        $settings = $a ? AgreementSettingsService::forTenant($a->tenantId) : null;
        if (! $a || ! $settings) {
            $this->error('Acordo não encontrado.');

            return self::FAILURE;
        }
        $lock = Cache::lock("agreements:advance:{$a->id}", 600);
        if (! $lock->get()) {
            $this->error('O acordo está em processamento. Tente de novo em instantes.');

            return self::FAILURE;
        }
        try {
            return AgreementActor::run($settings, fn () => $this->discard($a->id, $settings, $charges, $activities, $documents, $envelopes, $audit));
        } finally {
            $lock->release();
        }
    }

    private function discard(string $id, AgreementSettings $settings, TenantChargeWrites $charges, ActivitiesService $activities, DocumentsService $documents, OdsignEnvelopesService $envelopes, AuditService $audit): int
    {
        $a = Agreement::query()->with('installments')->findOrFail($id);
        if ($a->installments->contains('status', 'PAID')) {
            $this->error('Este acordo tem parcela paga e não pode ser excluído.');

            return self::FAILURE;
        }
        if ($a->installments->contains(static fn (AgreementInstallment $p) => $p->chargeId === null && $p->chargeRequestedAt !== null)) {
            $this->error('Há um boleto pedido ao provedor e ainda sem resposta. Espere a emissão terminar.');

            return self::FAILURE;
        }
        $issued = $a->installments->whereNotNull('chargeId')->sortBy('number');
        $tasks = Activity::query()->whereIn('id', array_filter([$a->activityId, $a->protocolActivityId, $a->defaultActivityId]))->whereNull('deletedAt')->get(['id', 'title']);
        $files = Document::query()->whereIn('id', array_filter([$a->documentId, $a->signedDocumentId, $a->slipsDocumentId]))->whereNull('deletedAt')->get(['id', 'fileName']);
        $envelope = $a->envelopeId ? OdsignEnvelope::query()->whereKey($a->envelopeId)->whereNull('deletedAt')->first(['id', 'status']) : null;
        $this->line("Acordo {$a->id}, situação {$a->status}, processo {$a->matterId}");
        foreach ($issued as $p) {
            $this->line("- boleto da parcela {$p->number}, de {$p->dueDate->format('d/m/Y')}");
        }
        foreach ($tasks as $task) {
            $this->line("- tarefa {$task->title}");
        }
        $this->line("- {$files->count()} documento(s)".($envelope ? " e o envelope do ODSign ({$envelope->status})" : ''));
        if (! $this->option('confirmar')) {
            $this->warn('Nada foi excluído. Repita com --confirmar para excluir.');

            return self::SUCCESS;
        }
        // Fora dos acordos em andamento, a rotina não emite de novo o que sai daqui.
        $a->update(['status' => 'CANCELED']);
        foreach ($issued as $p) {
            $charges->remove((string) $p->chargeId, (string) $settings->accountId);
            $p->update(['chargeId' => null, 'chargeRequestedAt' => null, 'chargeIssuedAt' => null]);
        }
        foreach ($tasks as $task) {
            $activities->remove($task->id, 'this');
        }
        if ($envelope) {
            $envelopes->delete($envelope->id, 'O acordo foi desfeito pelo escritório.');
        }
        foreach ($files as $file) {
            $documents->remove($file->id);
        }
        $audit->log(['action' => 'agreement.discard', 'entity' => 'Agreement', 'entityId' => $a->id, 'before' => ['matterId' => $a->matterId, 'total' => (string) $a->total, 'installments' => $a->installments->count()]]);
        $a->delete();
        $this->info('Acordo excluído. O processo pode receber outro.');

        return self::SUCCESS;
    }
}
