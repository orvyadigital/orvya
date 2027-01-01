<?php

namespace App\Modules\Superadmin\System;

use App\Core\Context\Ctx;
use App\Core\Errors\Errors;
use App\Core\Http\Attributes\HttpCode;
use App\Core\Http\Attributes\RequirePlatform;
use App\Core\Http\Attributes\RequirePlatformAreas;
use App\Core\Http\Controller;
use App\Core\Jobs\JobsService;
use App\Core\Logging\RecentErrors;
use App\Core\Services\AuditService;
use App\Core\Services\RateLimitService;
use App\Modules\Repository\Git\GitHubService;
use App\Modules\Repository\Tasks\AdminTaskService;
use App\Modules\Repository\Tasks\ExecutorStatus;
use App\Modules\Superadmin\OverviewService;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Artisan;

/**
 * Sistema no Console Admin (área Operação): uso do servidor ao vivo, ações predefinidas (sem terminal), tarefas com
 * falha, últimos erros, troca de versão com histórico e os detalhes da VPS (nome do host e DNS). Ler exige
 * platform.ops.read; agir, platform.ops.write.
 */
#[RequirePlatformAreas('OPERATIONS')]
class SystemController extends Controller
{
    public const ACTIONS = [
        'clear-cache' => 'Limpar cache',
        'restart-workers' => 'Reiniciar as filas',
        'retry-failed' => 'Reprocessar tarefas com falha',
    ];

    private const NOT_FAILED = 'Esta tarefa não está mais entre as que falharam.';

    public function __construct(
        private SystemInfo $info,
        private ReleaseService $releases,
        private HostAgent $host,
        private RecentErrors $errors,
        private AuditService $audit,
        private JobsService $jobs,
    ) {}

    #[RequirePlatform('platform.ops.read')]
    public function panel()
    {
        $this->releases->sync();
        $github = app(GitHubService::class);

        return [
            'version' => [
                'current' => $this->releases->currentVersion(),
                'gitSha' => substr((string) config('orvya.git_sha'), 0, 7) ?: null,
            ] + $this->info->details(),
            'deployAgent' => $this->releases->agentInstalled(),
            'hostAgent' => $this->host->installed(),
            'actions' => array_map(static fn ($k, $label) => ['key' => $k, 'label' => $label], array_keys(self::ACTIONS), self::ACTIONS),
            'errors' => $this->errors->list(),
            'releases' => $this->releases->history(),
            'active' => $this->releases->active(),
            'releaseNotes' => $this->releases->notesDraft(),
            'executor' => ['available' => app(ExecutorStatus::class)->get()['available']],
            'github' => ['enabled' => $github->enabled(), 'configured' => $github->configured()],
        ];
    }

    /** Amostra de CPU, RAM, disco e rede consultada periodicamente pelo Painel. */
    #[RequirePlatform('platform.ops.read')]
    public function resources()
    {
        return $this->info->resources();
    }

    #[RequirePlatform('platform.ops.write')]
    #[HttpCode(200)]
    public function action(string $action)
    {
        if (! isset(self::ACTIONS[$action])) {
            throw Errors::notFound('Ação desconhecida.');
        }
        app(RateLimitService::class)->hit('sa:system-action:'.Ctx::userId(), 20, 600);
        $detail = null;
        switch ($action) {
            case 'clear-cache':
                // Caches de configuração, rotas e visões deste contêiner e o cache da aplicação (banco 1 do Redis, separado das filas).
                Artisan::call('optimize:clear');
                $detail = 'configuração, rotas, telas e aplicação.';
                break;
            case 'restart-workers':
                // O Horizon termina as tarefas em andamento e sai; o Docker o sobe de novo com o código atual.
                Artisan::call('horizon:terminate');
                Artisan::call('queue:restart');
                $detail = 'cada uma termina a tarefa em andamento e reinicia.';
                break;
            case 'retry-failed':
                $n = app(OverviewService::class)->retryFailed('orvya')['retried'];
                $detail = $n === 1 ? '1 tarefa de volta à fila.' : "$n tarefas de volta à fila.";
                break;
        }
        if ($action !== 'retry-failed') {
            $this->audit->log(['action' => 'system.action.'.$action, 'entity' => 'System', 'entityId' => $action, 'tenantId' => null]);
        }

        OverviewService::forgetDashboard();

        return ['message' => self::ACTIONS[$action].': '.$detail];
    }

    #[RequirePlatform('platform.ops.write')]
    #[HttpCode(200)]
    public function clearErrors()
    {
        $this->errors->clear();
        $this->audit->log(['action' => 'system.errors.clear', 'entity' => 'System', 'entityId' => 'errors', 'tenantId' => null]);

        return ['cleared' => true];
    }

    /** As tarefas com falha, da mais nova para a mais antiga. Os dados de cada uma, que podem ser de clientes, não saem daqui. */
    #[RequirePlatform('platform.ops.read')]
    public function failedJobs()
    {
        $jobs = $this->jobs->records('failed', 1000);
        usort($jobs, static fn ($a, $b) => ($b['createdAt'] ?? 0) <=> ($a['createdAt'] ?? 0));

        return [
            'total' => count($jobs),
            'items' => array_map(static fn (array $job) => [
                'id' => $job['id'],
                'name' => $job['name'],
                'error' => mb_substr((string) ($job['failedReason'] ?? ''), 0, 300) ?: null,
                'createdAt' => empty($job['createdAt']) ? null : Carbon::createFromTimestampMs($job['createdAt'])->toISOString(),
            ], array_slice($jobs, 0, 50)),
        ];
    }

    #[RequirePlatform('platform.ops.write')]
    #[HttpCode(200)]
    public function retryJob(string $id)
    {
        $job = $this->failedJob($id);
        if (! $this->jobs->retryFailed($id)) {
            throw Errors::notFound(self::NOT_FAILED);
        }
        $this->audit->log(['action' => 'system.job.retry', 'entity' => 'Queue', 'entityId' => $id, 'tenantId' => null, 'after' => ['name' => $job['name']]]);
        OverviewService::forgetDashboard();

        return ['message' => 'Tarefa de volta à fila.'];
    }

    #[RequirePlatform('platform.ops.write')]
    #[HttpCode(200)]
    public function discardJob(string $id)
    {
        $job = $this->failedJob($id);
        $this->jobs->forget($id);
        $this->audit->log(['action' => 'system.job.discard', 'entity' => 'Queue', 'entityId' => $id, 'tenantId' => null, 'before' => ['name' => $job['name']]]);
        OverviewService::forgetDashboard();

        return ['message' => 'Tarefa descartada.'];
    }

    /** @return array<string, mixed> só uma que falhou: em andamento, a tarefa não é de ninguém mexer. */
    private function failedJob(string $id): array
    {
        $job = $this->jobs->find($id);

        return ($job['state'] ?? null) === 'failed' ? $job : throw Errors::notFound(self::NOT_FAILED);
    }

    /** Envia ao agente a versão e as notas da publicação. */
    #[RequirePlatform('platform.ops.write')]
    public function release()
    {
        $input = $this->body(SystemSchemas::release());

        return $this->releases->request(trim($input['version']), $input['notes']);
    }

    #[RequirePlatform('platform.ops.write')]
    #[HttpCode(200)]
    public function cancelRelease(string $id)
    {
        return $this->releases->cancel($id);
    }

    /** Consulta leve usada pelo Painel durante a troca de versão (a API pode ficar fora do ar por instantes). */
    #[RequirePlatform('platform.ops.read')]
    public function releaseStatus()
    {
        $this->releases->sync();

        return ['version' => $this->releases->currentVersion(), 'active' => $this->releases->active()];
    }

    /** Salva as notas da próxima versão no CHANGELOG.md. */
    #[RequirePlatform('platform.ops.write')]
    #[HttpCode(200)]
    public function saveReleaseNotes()
    {
        $input = $this->body(SystemSchemas::saveReleaseNotes());

        return app(AdminTaskService::class)->enqueue('release.changelog', [
            'version' => $this->releases->validateVersion(trim($input['version'])),
            'notes' => $input['notes'],
        ]);
    }

    #[RequirePlatform('platform.ops.read')]
    public function releaseNotesTask(string $id)
    {
        $task = app(AdminTaskService::class)->get($id);
        if ($task['kind'] !== 'release.changelog') {
            throw Errors::notFound();
        }

        return $task;
    }

    #[RequirePlatform('platform.ops.read')]
    public function vps()
    {
        return ['vps' => $this->info->vps(), 'agent' => ['installed' => $this->host->installed(), 'maxDns' => HostAgent::MAX_DNS], 'requests' => $this->host->requests()];
    }

    #[RequirePlatform('platform.ops.write')]
    #[HttpCode(200)]
    public function hostname()
    {
        app(RateLimitService::class)->hit('sa:host:'.Ctx::userId(), 10, 60);
        $host = $this->host->normalizeHostname($this->body(SystemSchemas::hostname())['hostname']);
        $id = $this->host->request('hostname', $host);
        $this->audit->log(['action' => 'system.host.hostname', 'entity' => 'System', 'entityId' => 'hostname', 'tenantId' => null, 'after' => ['hostname' => $host]]);

        return ['id' => $id, 'message' => "Pedido enviado ao servidor: nome do host → {$host}."];
    }

    #[RequirePlatform('platform.ops.write')]
    #[HttpCode(200)]
    public function dns()
    {
        app(RateLimitService::class)->hit('sa:host:'.Ctx::userId(), 10, 60);
        $servers = $this->host->normalizeDns($this->body(SystemSchemas::dns())['servers']);
        $id = $this->host->request('dns', implode(' ', $servers));
        $this->audit->log(['action' => 'system.host.dns', 'entity' => 'System', 'entityId' => 'dns', 'tenantId' => null, 'after' => ['servers' => $servers]]);

        return ['id' => $id, 'message' => 'Pedido enviado ao servidor: DNS → '.implode(', ', $servers).'.'];
    }
}
