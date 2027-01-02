<?php

namespace App\Modules\Superadmin;

use App\Core\Jobs\JobsService;
use App\Core\Services\MailService;
use App\Core\Shared\Permissions;
use App\Models\OutboundMessage;
use App\Models\PlatformInvoice;
use App\Models\ReconciliationItem;
use App\Models\Subscription;
use App\Models\Tenant;
use App\Models\TenantExport;
use App\Models\WebhookEvent;
use App\Modules\Subscription\MetricsService;
use App\Modules\Superadmin\System\HostBridge;
use Closure;
use Illuminate\Support\Carbon;
use Throwable;

/**
 * Painel do Orvya no console: os indicadores e o que pede atenção, na mesma ordem e no mesmo formato do Painel do ODSign (o
 * `TodayBoard` de lá; docs/modulos/console-odsign.md). Cada item é de uma área, e a pessoa só recebe os das dela.
 */
class BoardService
{
    /** O backup é diário: o mesmo limite do vigia do servidor (scripts/backup/orvya-backup-age.sh). */
    private const BACKUP_MAX_AGE_HOURS = 26;

    public function __construct(private JobsService $jobs, private MailService $mail, private MetricsService $metrics, private HostBridge $bridge) {}

    /**
     * @param  array{platformAreas: list<string>, isPrimarySuperAdmin?: bool}  $access
     * @return list<array{key: string, label: string, value: float|int, detail: string|null, link: string, money?: bool}>
     */
    public function cards(array $access): array
    {
        $cards = [];
        if (Permissions::hasPlatformArea($access, 'BILLING')) {
            $cards[] = ['key' => 'mrr', 'label' => 'Receita recorrente', 'value' => (float) $this->metrics->billingMetrics()['current']['mrr'], 'money' => true, 'detail' => 'por mês', 'link' => '/superadmin/billing?tab=subscriptions'];
        }
        if (Permissions::hasPlatformArea($access, 'CLIENTS')) {
            $cards[] = ['key' => 'active', 'label' => 'Escritórios ativos', 'value' => self::tenants()->whereIn('status', ['ACTIVE', 'PAST_DUE'])->count(), 'detail' => 'fora os testes grátis', 'link' => '/superadmin/accounts?status=ACTIVE'];
            $cards[] = ['key' => 'trials', 'label' => 'Testes ativos', 'value' => self::tenants()->where('status', 'TRIAL')->count(), 'detail' => 'teste grátis em andamento', 'link' => '/superadmin/accounts?status=TRIAL'];
            $cards[] = ['key' => 'signups', 'label' => 'Cadastros', 'value' => self::tenants()->where('createdAt', '>=', Carbon::now()->subDays(7))->count(), 'detail' => 'escritórios novos em 7 dias', 'link' => '/superadmin/accounts'];
        }

        return $cards;
    }

    /**
     * O que pede atenção, só com o que há. `danger` é problema; `warning`, algo a decidir; `info`, só para saber.
     *
     * @param  array{platformAreas: list<string>, isPrimarySuperAdmin?: bool}  $access
     * @param  list<array<string, mixed>>  $integrations  as de OverviewService::integrationStatuses
     * @return list<array{kind: string, label: string, count: int, detail: string|null, link: string, tone: string}>
     */
    public function pending(array $access, array $integrations): array
    {
        $items = [];
        $add = static function (array $areas, string $kind, string $label, callable $count, string $link, string $tone, string|Closure|null $detail = null) use (&$items, $access) {
            if (! array_filter($areas, static fn (string $area) => Permissions::hasPlatformArea($access, $area))) {
                return;
            }
            $n = (int) $count();
            if ($n > 0) {
                $items[] = ['kind' => $kind, 'label' => $label, 'count' => $n, 'detail' => $detail instanceof Closure ? $detail() : $detail, 'link' => $link, 'tone' => $tone]
                    // Campo de antes, que um app já instalado pode ler.
                    + ($kind === 'jobs' ? ['action' => 'retryFailedJobs'] : []);
            }
        };
        $overdue = static fn () => PlatformInvoice::admin()->where('status', 'OVERDUE');
        $soon = [Carbon::now(), Carbon::now()->addDays(7)];
        // Zero onde o backup não está instalado (teste, desenvolvimento): não há o que avisar.
        $backup = (int) @filemtime($this->bridge->dir('backup/last-verified'));

        $add(['BILLING'], 'overdue', 'Cobranças vencidas', static fn () => $overdue()->count(), '/superadmin/billing?status=OVERDUE', 'danger',
            static fn () => 'R$ '.number_format((float) $overdue()->sum('value'), 2, ',', '.').' em atraso');
        $add(['CLIENTS'], 'delinquent', 'Escritórios inadimplentes', static fn () => self::delinquent()->count(), '/superadmin/accounts?status=delinquent', 'danger', static function () {
            $suspended = self::delinquent()->where('status', 'SUSPENDED')->count();

            return $suspended === 0 ? 'nenhum suspenso' : ($suspended === 1 ? '1 suspenso' : "$suspended suspensos");
        });
        $add(['BILLING'], 'awaiting-payment', 'Contratações aguardando pagamento', static fn () => Subscription::admin()->where('status', 'PENDING_PAYMENT')->whereHas('tenant', static fn ($t) => $t->whereNull('deletedAt'))->count(),
            '/superadmin/billing?tab=subscriptions&status=PENDING_PAYMENT', 'warning', 'ou emissão da cobrança');
        $add(['CLIENTS'], 'ending', 'Testes acabando', static fn () => self::tenants()->where('status', 'TRIAL')->whereBetween('trialEndsAt', $soon)->count(), '/superadmin/accounts?status=trialExpiring', 'warning', 'terminam em até 7 dias');
        $add(['BILLING'], 'webhooks', 'Notificações de pagamento com falha', static fn () => WebhookEvent::admin()->where('status', 'FAILED')->count(), '/superadmin/billing?tab=reconciliation&section=webhooks&status=FAILED', 'danger', 'para processar de novo');
        $add(['BILLING'], 'reconciliation', 'Diferenças na conferência', static fn () => ReconciliationItem::admin()->where('status', 'OPEN')->count(), '/superadmin/billing?tab=reconciliation&section=items', 'warning', 'entre o Orvya e o provedor de cobrança');
        $add(['OPERATIONS'], 'jobs', 'Tarefas com falha', fn () => $this->failedJobs(), '/superadmin/system#jobs', 'danger', 'na fila, para reprocessar ou descartar');
        $add(['OPERATIONS'], 'backup', 'Backup atrasado', static fn () => $backup > 0 && $backup < Carbon::now()->subHours(self::BACKUP_MAX_AGE_HOURS)->getTimestamp() ? 1 : 0, '/superadmin/system', 'danger',
            static fn () => 'sem cópia conferida desde '.SuperadminUtil::brDateTime(Carbon::createFromTimestamp($backup)));
        $add(['PLATFORM'], 'mail', 'E-mails não entregues', static fn () => OutboundMessage::admin()->where('channel', 'EMAIL')->where('status', 'FAILED')->count(), '/superadmin/integrations/smtp', 'danger', 'para enviar de novo');
        $add(['PLATFORM'], 'smtp', 'E-mail não configurado', fn () => $this->mail->smtpSettings() ? 0 : 1, '/superadmin/integrations/smtp', 'danger', 'convites e redefinições de senha não saem');
        $add(['PLATFORM', 'OPERATIONS'], 'integrations', 'Integrações com erro', static fn () => count(array_filter($integrations, static fn ($i) => $i['status'] === 'error')), '/superadmin/integrations', 'danger', 'o último teste falhou');
        $add(['CLIENTS'], 'exports', 'Exportações em andamento', static fn () => TenantExport::admin()->whereIn('status', ['QUEUED', 'RUNNING'])->count(), '/superadmin/accounts?status=deleted', 'info');
        $add(['CLIENTS'], 'purge', 'Escritórios aguardando a exclusão definitiva', static fn () => Tenant::admin()->whereNotNull('deletedAt')->whereNull('purgedAt')->count(), '/superadmin/accounts?status=deleted', 'info');

        return $items;
    }

    private static function tenants()
    {
        return Tenant::admin()->whereNull('deletedAt');
    }

    /** Os mesmos da situação Inadimplentes da lista (TenantsAdminService). */
    private static function delinquent()
    {
        return self::tenants()->where(static fn ($q) => $q->where('status', 'PAST_DUE')->orWhere(static fn ($s) => $s->where('status', 'SUSPENDED')->where('suspendedReason', 'DELINQUENCY')));
    }

    private function failedJobs(): int
    {
        try {
            return (int) ($this->jobs->counts()['failed'] ?? 0);
        } catch (Throwable) {
            return 0;
        }
    }
}
