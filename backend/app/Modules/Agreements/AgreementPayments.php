<?php

namespace App\Modules\Agreements;

use App\Core\Database\Db;
use App\Models\Activity;
use App\Models\Agreement;
use App\Models\AgreementSettings;
use App\Models\ProviderCharge;
use App\Modules\Activities\ActivityUtils;

/**
 * As parcelas pagas: pelo boleto, vistas na cópia local das cobranças, ou pela equipe, que marca a linha na tarefa. Quando
 * tudo foi pago ou a tarefa foi encerrada, o acordo termina.
 */
class AgreementPayments
{
    private const PAID = ['RECEIVED', 'CONFIRMED', 'RECEIVED_IN_CASH', 'DUNNING_RECEIVED'];

    public function __construct(private AgreementEvents $events) {}

    public function sync(Agreement $a, AgreementSettings $settings): void
    {
        $task = $a->activityId ? Activity::query()->whereKey($a->activityId)->first(['id', 'status', 'description', 'deletedAt']) : null;
        $pending = $a->installments->where('status', 'PENDING');
        $charges = ProviderCharge::query()->whereIn('externalId', $pending->pluck('chargeId')->filter()->all())->whereIn('status', self::PAID)->get(['externalId', 'paidAt'])->keyBy('externalId');
        $lines = array_column(AgreementLines::read($task?->description), null, 'number');
        foreach ($pending->sortBy('number') as $p) {
            $charge = $charges->get((string) $p->chargeId);
            $line = $lines[$p->number] ?? null;
            if (! $charge && ! ($line['paid'] ?? false)) {
                continue;
            }
            $paidAt = substr((string) $charge?->paidAt, 0, 10) ?: ($line['paidAt'] ?? null) ?: ActivityUtils::spToday();
            Db::tx(function () use ($a, $settings, $p, $paidAt) {
                $p->update(['status' => 'PAID', 'paidAt' => ActivityUtils::pureDate($paidAt)]);
                $this->events->agreement($a, $settings, 'parcela_paga', ":{$p->number}");
            });
            if ($charge && $task) {
                AgreementTask::rewrite($a, static fn (string $description) => AgreementLines::markPaid($description, $p->number, $paidAt));
            }
        }
        if ($a->installments->every(static fn ($p) => $p->status === 'PAID')) {
            $a->update(['status' => 'SETTLED']);
        } elseif ($task && $task->deletedAt === null && $task->status !== 'OPEN') {
            $a->update(['status' => 'BROKEN']);
        }
    }
}
