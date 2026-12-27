<?php

namespace App\Modules\Agreements;

use App\Core\Context\Ctx;
use App\Core\Database\Db;
use App\Core\Errors\Errors;
use App\Core\Http\UploadFile;
use App\Core\Services\StorageService;
use App\Core\Shared\Money;
use App\Core\Shared\Validators;
use App\Core\Support\Phone;
use App\Models\Activity;
use App\Models\Agreement;
use App\Models\AgreementInstallment;
use App\Models\AgreementSettings;
use App\Models\Document;
use App\Modules\Activities\ActivitiesService;
use App\Modules\Activities\ActivityAttachmentsService;
use App\Modules\Activities\ActivityUtils;
use App\Modules\Activities\TaskTitle;
use Closure;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB as Database;
use Ramsey\Uuid\Uuid;

/**
 * As tarefas do acordo assinado: a que acompanha os pagamentos, no padrão que a equipe já usa (parcelas na descrição e PDFs
 * nos anexos), e a do protocolo no processo, para o dia da assinatura.
 */
class AgreementTask
{
    /** Não começa por "Acordo": é por esse começo que se acham as tarefas de acordo feitas pela equipe. */
    public const PROTOCOL_TITLE = 'Protocolo de acordo';

    public const DEFAULT_TITLE = 'Executar acordo inadimplente';

    private const SEPARATOR = "\n---\n";

    public function __construct(private ActivitiesService $activities, private ActivityAttachmentsService $attachments, private StorageService $storage) {}

    /** Cria a tarefa uma vez: a criação e o vínculo com o acordo são gravados juntos. */
    public function create(Agreement $a, AgreementSettings $settings): void
    {
        $a->activityId = Db::tx(function () use ($a, $settings) {
            $row = Agreement::query()->lockForUpdate()->findOrFail($a->id);
            if ($row->activityId === null) {
                $task = $this->activities->create([
                    'type' => 'TASK', 'titleItemId' => $settings->titleItemId, 'matterId' => $row->matterId, 'responsibleId' => $settings->responsibleId, 'responsibleTeamId' => $settings->responsibleTeamId,
                    'dueDate' => self::dueDate((string) ActivityUtils::isoOf($a->installments->min('dueDate'))), 'priority' => 0, 'description' => self::description($a, (array) $row->notes),
                ], ['skipAlerts' => true]);
                $row->update(['activityId' => $task['id']]);
            }

            return $row->activityId;
        });
        $a->syncOriginalAttribute('activityId');
    }

    /** Cria a tarefa do protocolo uma vez, para os mesmos responsáveis. */
    public function createProtocol(Agreement $a, AgreementSettings $settings): void
    {
        $a->protocolActivityId = Db::tx(function () use ($a, $settings) {
            $row = Agreement::query()->lockForUpdate()->findOrFail($a->id);
            if ($row->protocolActivityId === null) {
                $signed = ($a->signedAt ?? Carbon::now())->copy()->timezone('America/Sao_Paulo');
                $number = $a->matter->cnjNumber ? ' '.Validators::formatCnj($a->matter->cnjNumber) : '';
                $task = $this->activities->create([
                    'type' => 'TASK', 'titleItemId' => TaskTitle::registerTaskTitle($row->tenantId, self::PROTOCOL_TITLE)['titleItemId'], 'matterId' => $row->matterId,
                    'responsibleId' => $settings->responsibleId, 'responsibleTeamId' => $settings->responsibleTeamId, 'dueDate' => $signed->format('Y-m-d'), 'priority' => 0,
                    'description' => "Protocolar no processo$number o acordo com {$a->contact->name}, assinado pelo WhatsApp em {$signed->format('d/m/Y')}. O acordo assinado e os boletos estão nos anexos.",
                ], ['skipAlerts' => true]);
                $row->update(['protocolActivityId' => $task['id']]);
            }

            return $row->protocolActivityId;
        });
        $a->syncOriginalAttribute('protocolActivityId');
    }

    /**
     * Abre a tarefa de execução do acordo não cumprido, uma vez, para hoje e com os responsáveis dos acordos.
     *
     * @return bool false se ela já existia
     */
    public function createDefault(Agreement $a, AgreementSettings $settings, string $report): bool
    {
        return Db::tx(function () use ($a, $settings, $report) {
            $row = Agreement::query()->lockForUpdate()->findOrFail($a->id);
            if ($row->defaultActivityId !== null) {
                return false;
            }
            $number = $a->matter->cnjNumber ? ' '.Validators::formatCnj($a->matter->cnjNumber) : '';
            $open = $a->installments->where('status', 'PENDING')->sortBy('number')->map(static fn (AgreementInstallment $p) => sprintf('Parcela %02d, vencimento %s, %s', $p->number, AgreementRules::br((string) ActivityUtils::isoOf($p->dueDate)), AgreementRules::brl(Money::toCents($p->value))))->implode("\n");
            $task = $this->activities->create([
                'type' => 'TASK', 'titleItemId' => TaskTitle::registerTaskTitle($row->tenantId, self::DEFAULT_TITLE)['titleItemId'], 'matterId' => $row->matterId,
                'responsibleId' => $settings->responsibleId, 'responsibleTeamId' => $settings->responsibleTeamId, 'dueDate' => ActivityUtils::spToday(), 'priority' => 0,
                'description' => implode(self::SEPARATOR, ["Acordo não cumprido no processo$number, com {$a->contact->name}.\n\nParcelas em aberto:\n$open", $report]),
            ]);
            $row->update(['defaultActivityId' => $task['id']]);

            return true;
        });
    }

    /** Anexa um documento à tarefa do protocolo. Se a equipe já a excluiu, não há o que anexar. */
    public function attachToProtocol(Agreement $a, string $documentId, string $purpose, string $fileName): void
    {
        if (Activity::query()->whereKey($a->protocolActivityId)->whereNull('deletedAt')->exists()) {
            $this->attach($a, $documentId, "protocol-$purpose", $fileName, $a->protocolActivityId);
        }
    }

    /** Anexa um documento do acordo à tarefa que acompanha os pagamentos, ou à indicada, uma vez por finalidade. */
    public function attach(Agreement $a, string $documentId, string $purpose, string $fileName, ?string $activityId = null): void
    {
        $document = Document::query()->where('id', $documentId)->whereNull('deletedAt')->first();
        if (! $document?->storageKey) {
            throw Errors::rule('AGREEMENT_FILE_MISSING', 'Um documento do acordo foi excluído antes de ir para a tarefa.');
        }
        $bytes = $this->storage->getBuffer($document->storageKey);
        $this->attachments->upload((string) ($activityId ?? $a->activityId), [new UploadFile($bytes, $fileName, 'application/pdf', strlen($bytes))], [
            'key' => Uuid::uuid5(Uuid::NAMESPACE_URL, "orvya:agreement:{$a->id}:attachment:$purpose")->toString(),
        ]);
    }

    /**
     * Anotação do assistente. Antes da tarefa, fica no acordo e entra nela depois. O mesmo texto no mesmo dia não se repete.
     *
     * @return bool false quando o limite do dia acabou
     */
    public function note(Agreement $a, string $text): bool
    {
        $now = Carbon::now();
        $line = AgreementLines::note($text, $now);
        // Sem a hora: a repetição do pedido acontece minutos depois.
        $body = mb_substr($line, mb_strpos($line, '] ') + 2);

        return Db::tx(function () use ($a, $now, $line, $body) {
            $row = Agreement::query()->lockForUpdate()->findOrFail($a->id);
            $written = $row->activityId ? (string) Activity::query()->whereKey($row->activityId)->value('description') : implode("\n", (array) $row->notes);
            foreach (explode("\n", $written) as $existing) {
                if (AgreementLines::notesToday($existing, $now) > 0 && str_ends_with($existing, "] $body")) {
                    return true;
                }
            }
            if (AgreementLines::notesToday($written, $now) >= AgreementLines::NOTES_PER_DAY) {
                return false;
            }
            if ($row->activityId) {
                self::rewrite($row, static fn (string $description) => rtrim($description)."\n".$line);
            } else {
                $row->update(['notes' => [...(array) $row->notes, $line]]);
            }

            return true;
        });
    }

    /** Troca a descrição da tarefa sem perder o que a equipe escreveu no intervalo. @param Closure(string): string $change */
    public static function rewrite(Agreement $a, Closure $change): void
    {
        Db::tx(static function () use ($a, $change) {
            $task = Activity::query()->whereKey($a->activityId)->whereNull('deletedAt')->lockForUpdate()->first();
            if (! $task) {
                return;
            }
            $description = $change((string) $task->description);
            if ($description !== (string) $task->description) {
                $now = Carbon::now();
                Activity::query()->whereKey($task->id)->update([
                    'description' => $description, 'version' => Database::raw('"version" + 1'), 'updatedAt' => $now, 'descriptionUpdatedAt' => $now, 'descriptionUpdatedById' => Ctx::userId(),
                ]);
            }
        });
    }

    /** @param list<string> $notes */
    private static function description(Agreement $a, array $notes): string
    {
        $installments = $a->installments->sortBy('number');
        $transfers = $installments->map(static fn (AgreementInstallment $p) => sprintf('PARCELA %02d  -  VALOR: R$ 0,00  -  DATA:', $p->number))->implode("\n");

        return implode(self::SEPARATOR, array_filter([
            AgreementLines::write($installments->map(static fn (AgreementInstallment $p) => [
                'number' => $p->number, 'dueDate' => (string) ActivityUtils::isoOf($p->dueDate), 'cents' => Money::toCents($p->value), 'paidAt' => $p->paidAt ? ActivityUtils::isoOf($p->paidAt) : null,
            ])->values()->all()),
            'Tel. Devedor: '.Phone::format($a->phone),
            'Assinado pelo WhatsApp em '.$a->signedAt?->copy()->timezone('America/Sao_Paulo')->format('d/m/Y').'; o acordo assinado está nos anexos. O protocolo no processo está na tarefa "'.self::PROTOCOL_TITLE.'".',
            "Repasses ao cliente:\n$transfers",
            implode("\n", $notes),
        ]));
    }

    /** Prazo da tarefa no costume do escritório: a segunda quinta-feira do mês seguinte ao primeiro vencimento. */
    public static function dueDate(string $firstDue): string
    {
        return Carbon::parse($firstDue.'T00:00:00Z')->startOfMonth()->addMonth()->nthOfMonth(2, Carbon::THURSDAY)->format('Y-m-d');
    }
}
