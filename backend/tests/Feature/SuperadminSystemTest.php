<?php

namespace Tests\Feature;

use App\Core\Database\Db;
use App\Core\Errors\Errors;
use App\Core\Errors\ExceptionRenderer;
use App\Core\Jobs\HandlerJob;
use App\Core\Jobs\JobsService;
use App\Core\Logging\RecentErrors;
use App\Core\Services\SettingsService;
use App\Models\AdminTask;
use App\Models\AppRelease;
use App\Models\AuditLog;
use App\Modules\Repository\Git\GitHubService;
use App\Modules\Repository\Tasks\AdminTaskService;
use App\Modules\Repository\Tasks\ExecutorStatus;
use App\Modules\Superadmin\System\ReleaseChangelog;
use App\Modules\Superadmin\System\ReleaseService;
use Illuminate\Database\QueryException;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Process;
use Laravel\Horizon\Horizon;
use Tests\ApiClient;
use Tests\TestCase;

/** Super Admin › Sistema e Servidor: uso do servidor, ações, tarefas com falha, últimos erros, versões e detalhes da VPS. */
class SuperadminSystemTest extends TestCase
{
    private string $bridge;

    protected function setUp(): void
    {
        parent::setUp();
        $this->bridge = sys_get_temp_dir().'/orvya-host-bridge-'.self::uid();
        config(['orvya.host_bridge_dir' => $this->bridge, 'orvya.app_version' => '1.0.2']);
    }

    protected function tearDown(): void
    {
        AppRelease::admin()->whereIn('status', ['PENDING', 'RUNNING'])->update(['status' => 'CANCELED']);
        File::deleteDirectory($this->bridge);
        parent::tearDown();
    }

    private function ops(): array
    {
        return $this->createSuperAdmin('SUPER_ADMIN', ['OPERATIONS']);
    }

    public function test_painel_exige_a_area_operacao_e_escrita_para_agir(): void
    {
        $panel = $this->ops()['client']->get('/superadmin/system');
        $this->assertSame(200, $panel->status(), $panel->getContent());
        $this->assertSame('1.0.2', $panel->json('version.current'));
        $this->assertFalse($panel->json('deployAgent'));
        $this->assertSame(['clear-cache', 'restart-workers', 'retry-failed'], array_column($panel->json('actions'), 'key'));
        $this->assertSame(403, $this->createSuperAdmin('SUPER_ADMIN', ['BILLING'])['client']->get('/superadmin/system')->status());
        $support = $this->createSuperAdmin('SUPPORT', ['OPERATIONS'])['client'];
        $this->assertSame(200, $support->get('/superadmin/system/resources')->status());
        $this->assertSame(403, $support->post('/superadmin/system/actions/retry-failed')->status());
        $this->assertSame(403, $support->post('/superadmin/system/releases', ['version' => '1.0.3', 'notes' => 'n'])->status());
        $this->assertSame(403, $support->put('/superadmin/system/releases/notes', ['version' => '1.0.3', 'notes' => 'n'])->status());
        $this->assertSame(403, $support->post('/superadmin/system/vps/hostname', ['hostname' => 'app.exemplo.com'])->status());
        // O painel do Horizon, que também repete tarefas, pede a mesma permissão.
        $horizon = fn (ApiClient $client): bool => Horizon::check(Request::create('/horizon', 'GET', [], (fn () => $this->cookies())->call($client)));
        $this->assertSame([false, true], [$horizon($support), $horizon($this->ops()['client'])]);
    }

    public function test_uso_do_servidor_traz_cpu_memoria_disco_rede_e_historico(): void
    {
        $r = $this->ops()['client']->get('/superadmin/system/resources');
        $this->assertSame(200, $r->status(), $r->getContent());
        foreach (['cpu.percent', 'memory.totalMb', 'disk.totalGb', 'network'] as $key) {
            $this->assertNotNull($r->json($key), $key);
        }
        $this->assertNotEmpty($r->json('history'));
        $this->assertArrayHasKey('t', $r->json('history.0'));
    }

    public function test_acoes_predefinidas_e_ultimos_erros(): void
    {
        $sa = $this->ops();
        $this->assertSame(404, $sa['client']->post('/superadmin/system/actions/rm-rf')->status());
        $retry = $sa['client']->post('/superadmin/system/actions/retry-failed');
        $this->assertSame(200, $retry->status(), $retry->getContent());
        $this->assertMatchesRegularExpression('/^Reprocessar tarefas com falha: (1 tarefa|\d+ tarefas) de volta à fila\.$/u', $retry->json('message'));

        $marker = 'Falha de teste '.self::uid();
        Log::channel('recent')->error($marker, ['exception' => new \RuntimeException('detalhe que não sai')]);
        Log::channel('recent')->warning('Aviso que não entra '.self::uid());
        $errors = $sa['client']->get('/superadmin/system')->json('errors');
        $mine = array_values(array_filter($errors, static fn ($e) => $e['message'] === $marker));
        $this->assertCount(1, $mine);
        $this->assertSame('ERROR', $mine[0]['level']);
        $this->assertSame(\RuntimeException::class, $mine[0]['exception']);
        $this->assertStringNotContainsString('Aviso que não entra', json_encode($errors));
        $this->assertSame(200, $sa['client']->del('/superadmin/system/errors')->status());
        $this->assertSame([], app(RecentErrors::class)->list());
        $this->assertSame(1, AuditLog::admin()->where('action', 'system.errors.clear')->where('actorId', $sa['user']->id)->count());
    }

    public function test_tarefas_com_falha_sao_listadas_sem_os_dados_e_reprocessadas_ou_descartadas_uma_a_uma(): void
    {
        $sa = $this->ops();
        $jobs = app(JobsService::class);
        // A tarefa aponta para uma exportação que não existe: de volta à fila, ela não muda nada.
        $fail = static function () use ($jobs): string {
            $job = $jobs->enqueue('tenants.export', ['exportId' => 'inexistente-'.self::uid(), 'cliente' => 'dado-que-nao-sai']);
            $jobs->markFailed($job['id'], 'Tempo esgotado ao falar com o serviço', []);

            return $job['id'];
        };
        [$first, $second] = [$fail(), $fail()];
        try {
            $list = $sa['client']->get('/superadmin/system/failed-jobs');
            $this->assertSame(200, $list->status(), $list->getContent());
            $this->assertStringNotContainsString('dado-que-nao-sai', $list->getContent());
            $mine = array_values(array_filter($list->json('items'), static fn (array $j) => in_array($j['id'], [$first, $second], true)));
            $this->assertCount(2, $mine);
            $this->assertSame(['id', 'name', 'error', 'createdAt'], array_keys($mine[0]));
            $this->assertSame(['tenants.export', 'Tempo esgotado ao falar com o serviço'], [$mine[0]['name'], $mine[0]['error']]);
            $this->assertGreaterThanOrEqual(2, $list->json('total'));

            $this->assertSame(200, $sa['client']->post("/superadmin/system/failed-jobs/$first/retry")->status());
            $this->assertSame('waiting', $jobs->find($first)['state']);
            $this->assertSame(200, $sa['client']->del("/superadmin/system/failed-jobs/$second")->status());
            $this->assertNull($jobs->find($second));
            // Fora das que falharam, a tarefa não é de ninguém mexer.
            foreach ([$first, $second, 'nao-existe'] as $id) {
                $this->assertSame(404, $sa['client']->post("/superadmin/system/failed-jobs/$id/retry")->status(), $id);
                $this->assertSame(404, $sa['client']->del("/superadmin/system/failed-jobs/$id")->status(), $id);
            }
            $log = AuditLog::admin()->where('actorId', $sa['user']->id)->whereIn('action', ['system.job.retry', 'system.job.discard'])->pluck('entityId', 'action')->all();
            $this->assertEquals(['system.job.retry' => $first, 'system.job.discard' => $second], $log);

            $third = $fail();
            $support = $this->createSuperAdmin('SUPPORT', ['OPERATIONS'])['client'];
            $this->assertSame(200, $support->get('/superadmin/system/failed-jobs')->status());
            $this->assertSame(403, $support->post("/superadmin/system/failed-jobs/$third/retry")->status());
            $this->assertSame(403, $support->del("/superadmin/system/failed-jobs/$third")->status());
            $this->assertSame(403, $this->createSuperAdmin('SUPER_ADMIN', ['PLATFORM'])['client']->get('/superadmin/system/failed-jobs')->status());
            $this->assertSame('failed', $jobs->find($third)['state']);
        } finally {
            foreach ([$first, $second, $third ?? null] as $id) {
                $id === null || $jobs->forget($id);
            }
        }
    }

    public function test_erro_de_consulta_aparece_uma_vez_e_sem_o_sql_e_os_valores(): void
    {
        $sa = $this->ops();
        $jobs = app(JobsService::class);
        $email = self::uid().'@exemplo.com';
        $reason = 'SQLSTATE[42703]: Undefined column: 7 ERROR:  column "inexistente" does not exist';
        $jobs->register('teste.consulta', static fn () => Db::admin()->select('SELECT 1 FROM "User" WHERE email = ? AND inexistente', [$email]));
        $id = $jobs->enqueue('teste.consulta')['id'];
        try {
            $jobs->execute($id, 'teste.consulta', [], 0, 2, []);
            $this->fail('A consulta deveria falhar.');
        } catch (QueryException $e) {
            $this->assertStringContainsString($email, $e->getMessage());
        }
        $this->assertSame(['delayed', $reason], [$jobs->find($id)['state'], $jobs->find($id)['failedReason']]);

        (new HandlerJob($id, 'teste.consulta', [], []))->failed($e);
        $this->assertSame($reason, array_column($sa['client']->get('/superadmin/system/failed-jobs')->json('items'), 'error', 'id')[$id]);
        // Quem pediu a tarefa só lê o motivo escrito para a pessoa.
        $this->assertSame(Errors::GENERIC_ERROR_MESSAGE, $jobs->status($id)['failedReason']);
        $jobs->markFailed($id, Errors::rule('TESTE', 'O arquivo não tem linhas.'), []);
        $this->assertSame('O arquivo não tem linhas.', $jobs->status($id)['failedReason']);
        $jobs->forget($id);

        foreach (["\nDETAIL:  Key (email)=($email) already exists.", ": \"$email\"", " (Connection: admin, SQL: select '$email')"] as $data) {
            $this->assertSame('Falha: SQLSTATE[23505]: 7 ERROR:  motivo', Errors::withoutQueryData("Falha: SQLSTATE[23505]: 7 ERROR:  motivo$data"));
        }
        Log::channel('recent')->error($e->getMessage(), ['exception' => $e]);
        $this->assertContains(str_replace('  ', ' ', $reason), array_column(app(RecentErrors::class)->list(), 'message'));

        Log::spy();
        $this->assertSame(500, ExceptionRenderer::render($e, Request::create('/api/v1/teste'))->getStatusCode());
        Log::shouldNotHaveReceived('error');
    }

    public function test_troca_de_versao_grava_o_pedido_cancela_e_acompanha_o_agente(): void
    {
        $settings = app(SettingsService::class);
        $previous = $settings->get(SettingsService::APP_VERSION_SETTING_KEY);
        $settings->remove(ReleaseService::NOTES_DRAFT);
        $sa = $this->ops();
        $c = $sa['client'];
        try {
            $this->assertSame('version', $c->post('/superadmin/system/releases', ['version' => 'v2', 'notes' => 'n'])->json('error.details.fieldErrors.0.path'));
            $this->assertStringContainsString('maior que a atual', $c->post('/superadmin/system/releases', ['version' => '1.0.2', 'notes' => 'n'])->getContent());
            $withoutNotes = $c->post('/superadmin/system/releases', ['version' => '1.0.3']);
            $this->assertSame(201, $withoutNotes->status(), $withoutNotes->getContent());
            $this->assertSame('', $withoutNotes->json('notes'));
            $c->post('/superadmin/system/releases/'.$withoutNotes->json('id').'/cancel');

            // Notas num campo só, uma alteração por linha.
            $created = $c->post('/superadmin/system/releases', ['version' => '1.0.3', 'notes' => "- Ajuste A\n- Ajuste B\n"]);
            $this->assertSame(201, $created->status(), $created->getContent());
            $id = $created->json('id');
            $this->assertSame("- Ajuste A\n- Ajuste B", $created->json('notes'));
            $this->assertSame('1.0.2', $created->json('previousVersion'));
            $this->assertSame("1.0.3\n", file_get_contents("{$this->bridge}/deploy/requests/$id.version"));
            // A entrada vai junto para o agente.
            $this->assertMatchesRegularExpression('#^\#\# \[1\.0\.3\] — \d{2}/\d{2}/\d{4}\n\n- Ajuste A\n- Ajuste B\n$#u', (string) file_get_contents("{$this->bridge}/deploy/requests/$id.changelog.md"));
            $this->assertSame('RELEASE_IN_PROGRESS', $c->post('/superadmin/system/releases', ['version' => '1.0.4', 'notes' => 'n'])->json('error.code'));

            $this->assertSame('CANCELED', $c->post("/superadmin/system/releases/$id/cancel")->json('status'));
            $this->assertFileDoesNotExist("{$this->bridge}/deploy/requests/$id.version");

            // O agente assume o pedido: em andamento não cancela; concluído, a versão informada acompanha.
            $id = $c->post('/superadmin/system/releases', ['version' => '1.0.3', 'notes' => 'n'])->json('id');
            File::ensureDirectoryExists("{$this->bridge}/deploy/status");
            File::put("{$this->bridge}/deploy/status/$id.status", "running\n");
            File::put("{$this->bridge}/deploy/status/$id.log", "==> Construindo\n");
            $status = $c->get('/superadmin/system/releases/status');
            $this->assertSame('RUNNING', $status->json('active.status'));
            $this->assertStringContainsString('Construindo', $status->json('active.log'));
            $this->assertSame('RELEASE_STARTED', $c->post("/superadmin/system/releases/$id/cancel")->json('error.code'));
            File::put("{$this->bridge}/deploy/status/$id.status", "success\n");
            $this->assertNull($c->get('/superadmin/system/releases/status')->json('active'));
            $row = AppRelease::admin()->findOrFail($id);
            $this->assertSame('SUCCESS', $row->status);
            $this->assertNotNull($row->finishedAt);
            $this->assertSame('1.0.3', $settings->get(SettingsService::APP_VERSION_SETTING_KEY)['version']);
            $this->assertSame(1, AuditLog::admin()->where('action', 'system.release.result')->where('entityId', $id)->count());
            $this->assertSame($id, $c->get('/superadmin/system')->json('releases.0.id'));
        } finally {
            $previous !== null ? $settings->set(SettingsService::APP_VERSION_SETTING_KEY, $previous) : $settings->remove(SettingsService::APP_VERSION_SETTING_KEY);
        }
    }

    public function test_troca_que_o_agente_deixou_no_meio_nao_trava_a_proxima(): void
    {
        $c = $this->ops()['client'];
        $id = $c->post('/superadmin/system/releases', ['version' => '1.0.3', 'notes' => 'n'])->json('id');
        $status = "{$this->bridge}/deploy/status/$id.status";
        File::ensureDirectoryExists(dirname($status));
        File::put($status, "running\n");
        File::put("{$this->bridge}/deploy/status/$id.log", "==> Parando a fila\n");

        // O systemd dá 1 hora ao agente, mais o tempo de encerrá-lo: até ali, a troca segue em andamento.
        touch($status, time() - 75 * 60);
        $this->assertSame('RUNNING', $c->get('/superadmin/system/releases/status')->json('active.status'));
        $this->assertSame('RELEASE_IN_PROGRESS', $c->post('/superadmin/system/releases', ['version' => '1.0.4', 'notes' => 'n'])->json('error.code'));

        touch($status, time() - 2 * 3600);
        $next = $c->post('/superadmin/system/releases', ['version' => '1.0.4', 'notes' => 'n']);
        $this->assertSame(201, $next->status(), $next->getContent());
        $row = AppRelease::admin()->findOrFail($id);
        $this->assertSame('FAILED', $row->status);
        $this->assertNotNull($row->finishedAt);
        $this->assertStringContainsString("==> Parando a fila\n\n==> O agente do servidor parou sem terminar esta troca.", $row->log);
    }

    public function test_situacao_vazia_segue_em_andamento_e_a_troca_concluida_depois_deixa_de_ser_falha(): void
    {
        $settings = app(SettingsService::class);
        $previous = $settings->get(SettingsService::APP_VERSION_SETTING_KEY);
        $c = $this->ops()['client'];
        try {
            $id = $c->post('/superadmin/system/releases', ['version' => '1.0.3', 'notes' => 'n'])->json('id');
            $status = "{$this->bridge}/deploy/status/$id.status";
            File::ensureDirectoryExists(dirname($status));
            File::put($status, '');
            $this->assertSame('RUNNING', $c->get('/superadmin/system/releases/status')->json('active.status'));
            touch($status, time() - 2 * 3600);
            $this->assertNull($c->get('/superadmin/system/releases/status')->json('active'));
            $this->assertSame('FAILED', AppRelease::admin()->findOrFail($id)->status);

            // O agente voltou e fechou o pedido com a versão nova no ar.
            File::put($status, "success\n");
            $c->get('/superadmin/system/releases/status');
            $this->assertSame('SUCCESS', AppRelease::admin()->findOrFail($id)->status);
            $this->assertSame('1.0.3', $settings->get(SettingsService::APP_VERSION_SETTING_KEY)['version']);
        } finally {
            $previous !== null ? $settings->set(SettingsService::APP_VERSION_SETTING_KEY, $previous) : $settings->remove(SettingsService::APP_VERSION_SETTING_KEY);
        }
    }

    public function test_backup_sem_copia_conferida_pede_atencao(): void
    {
        $c = $this->ops()['client'];
        $backup = static fn () => collect($c->get('/superadmin/dashboard')->assertOk()->json('pending'))->firstWhere('kind', 'backup');
        // Servidor sem o backup instalado: nada a dizer.
        $this->assertNull($backup());

        $last = "{$this->bridge}/backup/last-verified";
        File::ensureDirectoryExists(dirname($last));
        touch($last, time() - 25 * 3600);
        $this->assertNull($backup());
        touch($last, Carbon::parse('2026-01-10 03:20:00', 'UTC')->getTimestamp());
        $item = $backup();
        $this->assertSame(['Backup atrasado', 'sem cópia conferida desde 10/01/2026 00:20', 'danger'], [$item['label'], $item['detail'], $item['tone']]);
    }

    public function test_notas_da_versao_exigem_o_executor(): void
    {
        $c = $this->ops()['client'];
        // Salvar confere a versão e as notas antes de ir ao executor. A geração pela IA saiu (01/12/2026).
        $this->assertContains($c->post('/superadmin/system/releases/notes', ['version' => '1.0.3'])->status(), [404, 405]);
        $this->assertSame('version', $c->put('/superadmin/system/releases/notes', ['version' => '1.0.2', 'notes' => '- A'])->json('error.details.fieldErrors.0.path'));
        $this->assertSame('notes', $c->put('/superadmin/system/releases/notes', ['version' => '1.0.3', 'notes' => ' '])->json('error.details.fieldErrors.0.path'));
        $this->assertSame('EXECUTOR_OFFLINE', $c->put('/superadmin/system/releases/notes', ['version' => '1.0.3', 'notes' => '- A'])->json('error.code'));
    }

    public function test_changelog_troca_a_entrada_da_versao_sem_repetir(): void
    {
        $dir = sys_get_temp_dir().'/orvya-changelog-'.self::uid();
        File::ensureDirectoryExists($dir);
        try {
            $at = Carbon::parse('2026-11-25 12:00:00', 'UTC');
            $changelog = new ReleaseChangelog($dir);
            // Sem o arquivo, ele nasce com o título.
            $changelog->save('1.0.2', "- Primeira\n", $at);
            $this->assertSame("# Histórico de versões\n\n## [1.0.2] — 25/11/2026\n\n- Primeira\n", file_get_contents("$dir/CHANGELOG.md"));

            // Salvar de novo a mesma versão troca a entrada, no topo.
            $changelog->save('1.0.3', '- Rascunho', $at);
            $changelog->save('1.0.3', "- Ajuste A\r\n- Ajuste B", $at);
            $this->assertSame("# Histórico de versões\n\n## [1.0.3] — 25/11/2026\n\n- Ajuste A\n- Ajuste B\n\n## [1.0.2] — 25/11/2026\n\n- Primeira\n", file_get_contents("$dir/CHANGELOG.md"));

            // Outra versão no lugar da salva por engano.
            $changelog->save('1.0.4', '- Certa', $at, replaces: '1.0.3');
            $this->assertSame("# Histórico de versões\n\n## [1.0.4] — 25/11/2026\n\n- Certa\n\n## [1.0.2] — 25/11/2026\n\n- Primeira\n", file_get_contents("$dir/CHANGELOG.md"));
            $this->assertSame(['CHANGELOG.md'], array_values(array_diff(scandir($dir) ?: [], ['.', '..'])), 'Sem arquivo temporário sobrando.');
        } finally {
            File::deleteDirectory($dir);
        }
    }

    public function test_notas_salvas_no_changelog_podem_ser_atualizadas_na_publicacao(): void
    {
        // Versões só deste teste: as trocas concluídas de outros testes continuam no banco.
        $n = random_int(1000, 9999);
        config(['orvya.app_version' => "8000.$n.0"]);
        [$wrong, $next] = ["8000.$n.2", "8000.$n.1"];
        $repo = sys_get_temp_dir().'/orvya-release-'.self::uid();
        File::ensureDirectoryExists($repo);
        $settings = app(SettingsService::class);
        $settings->remove(ReleaseService::NOTES_DRAFT);
        AdminTask::admin()->whereIn('status', ['QUEUED', 'RUNNING'])->update(['status' => 'FAILED', 'finishedAt' => now()]);
        try {
            $git = static fn (array $args) => Process::path($repo)->run(['git', '-c', 'user.name=T', '-c', 'user.email=t@t.local', ...$args])->throw();
            $git(['init', '-q']);
            File::put("$repo/CHANGELOG.md", "# Histórico de versões\n\n## [8000.$n.0] — 24/11/2026\n\n- Versão em execução\n");
            $git(['add', '.']);
            $git(['commit', '-qm', 'Versão em execução']);
            config(['repository.workspace' => $repo]);
            Cache::put(ExecutorStatus::KEY, ['workspace' => ['isRepo' => true, 'branch' => 'main', 'problem' => null], 'at' => now()->toIso8601String()], 60);
            $c = $this->ops()['client'];

            // Salvas com o número errado e depois com o certo: só a entrada certa fica, no topo e uma vez.
            $first = $this->saveNotes($c, ['version' => $wrong, 'notes' => '- Número errado']);
            $this->assertSame('DONE', $first->status, (string) $first->error);
            $task = $this->saveNotes($c, ['version' => $next, 'notes' => "- Ajuste A\n- Ajuste B"]);
            $this->assertSame('DONE', $task->status, (string) $task->error);
            $log = (string) file_get_contents("$repo/CHANGELOG.md");
            $this->assertStringStartsWith("# Histórico de versões\n\n## [$next] — ", $log);
            $this->assertStringContainsString("\n\n- Ajuste A\n- Ajuste B\n\n## [8000.$n.0] — 24/11/2026\n", $log);
            $this->assertStringNotContainsString($wrong, $log);
            $this->assertTrue(AuditLog::admin()->where('action', 'system.release.notes')->where('entityId', $task->id)->exists());

            // O CHANGELOG.md fica para o commit, e a gaveta reabre com as notas salvas.
            $this->assertSame(1, $settings->get(GitHubService::STATUS)['pending']);
            $draft = $c->get('/superadmin/system')->json('releaseNotes');
            $this->assertSame([$next, "- Ajuste A\n- Ajuste B"], [$draft['version'], $draft['notes']]);

            $created = $c->post('/superadmin/system/releases', ['version' => $next, 'notes' => '- Notas atualizadas']);
            $this->assertSame(201, $created->status(), $created->getContent());
            $this->assertSame('- Notas atualizadas', $created->json('notes'));
        } finally {
            $settings->remove(ReleaseService::NOTES_DRAFT);
            $settings->remove(GitHubService::STATUS);
            Cache::forget(ExecutorStatus::KEY);
            File::deleteDirectory($repo);
        }
    }

    /** Salva as notas pela API e roda a tarefa como o executor do repositório. */
    private function saveNotes(ApiClient $c, array $body): AdminTask
    {
        $r = $c->put('/superadmin/system/releases/notes', $body);
        $this->assertSame(200, $r->status(), $r->getContent());
        $tasks = app(AdminTaskService::class);
        $task = $tasks->claimNext();
        $this->assertNotNull($task);
        $this->assertSame($r->json('id'), $task->id);

        return $tasks->run($task);
    }

    public function test_vps_valida_e_grava_um_pedido_por_vez(): void
    {
        $c = $this->ops()['client'];
        $vps = $c->get('/superadmin/system/vps');
        $this->assertSame(200, $vps->status(), $vps->getContent());
        $this->assertFalse($vps->json('agent.installed'));
        $this->assertSame(4, $vps->json('agent.maxDns'));

        $this->assertSame('hostname', $c->post('/superadmin/system/vps/hostname', ['hostname' => '-ruim_.com'])->json('error.details.fieldErrors.0.path'));
        $this->assertSame('servers.1', $c->post('/superadmin/system/vps/dns', ['servers' => ['1.1.1.1', '127.0.0.1']])->json('error.details.fieldErrors.0.path'));
        $this->assertSame(422, $c->post('/superadmin/system/vps/dns', ['servers' => ['1.1.1.1', '8.8.8.8', '9.9.9.9', '1.0.0.1', '8.8.4.4']])->status());

        $ok = $c->post('/superadmin/system/vps/hostname', ['hostname' => 'App.Exemplo.com.br']);
        $this->assertSame(200, $ok->status(), $ok->getContent());
        $id = $ok->json('id');
        $this->assertSame("op=hostname\nvalue=app.exemplo.com.br\n", file_get_contents("{$this->bridge}/host/requests/$id.req"));
        // A pasta da situação é só do agente: o painel não escreve nela.
        $this->assertFileExists("{$this->bridge}/host/requests/$id.meta");
        $this->assertSame([], glob("{$this->bridge}/host/status/*"));
        $this->assertSame('HOST_CHANGE_IN_PROGRESS', $c->post('/superadmin/system/vps/dns', ['servers' => ['1.1.1.1']])->json('error.code'));
        $req = $c->get('/superadmin/system/vps')->json('requests.0');
        $this->assertSame(['hostname', 'pending', 'app.exemplo.com.br'], [$req['op'], $req['status'], $req['value']]);

        // O agente atende: o próximo pedido passa.
        File::move("{$this->bridge}/host/requests/$id.req", "{$this->bridge}/host/$id.done");
        File::ensureDirectoryExists("{$this->bridge}/host/status");
        File::put("{$this->bridge}/host/status/$id.status", "success\n");
        $dns = $c->post('/superadmin/system/vps/dns', ['servers' => ['1.1.1.1', '', '2606:4700:4700::1111']]);
        $this->assertSame(200, $dns->status());

        // O agente parou no meio deste: passado o limite de tempo dele, o painel aceita outro.
        $id = $dns->json('id');
        File::delete("{$this->bridge}/host/requests/$id.req");
        File::put("{$this->bridge}/host/status/$id.status", "running\n");
        $this->assertSame('HOST_CHANGE_IN_PROGRESS', $c->post('/superadmin/system/vps/dns', ['servers' => ['9.9.9.9']])->json('error.code'));
        touch("{$this->bridge}/host/status/$id.status", time() - 3600);
        $this->assertSame('failed', $c->get('/superadmin/system/vps')->json('requests.0.status'));
        $this->assertSame(200, $c->post('/superadmin/system/vps/dns', ['servers' => ['9.9.9.9']])->status());
    }
}
