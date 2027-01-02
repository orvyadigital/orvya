<?php

namespace Tests\Feature;

use App\Core\Jobs\JobsService;
use App\Core\Services\MailService;
use App\Core\Services\StorageService;
use App\Models\OutboundMessage;
use App\Models\TenantExport;
use App\Modules\Superadmin\TenantsAdminService;
use Illuminate\Contracts\Bus\Dispatcher;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Redis;
use Illuminate\Support\Str;
use Tests\TestCase;

/**
 * Recuperação de trabalho assíncrono interrompido (intenção de async-recovery.test.ts) nas partes sem teste até aqui:
 * a varredura da caixa de saída de e-mail (mail.sweep) e a limpeza de exportações (exports.cleanup). Webhooks, jobs,
 * crons perdidos e monitoramento já têm os seus em AsaasTest, Revisao/JobsReservaTest, Revisao/CronRecuperacaoTest
 * e MonitorsTest.
 */
class AsyncRecuperacaoTest extends TestCase
{
    private function outbound(string $status, int $attempts, ?Carbon $lastAttemptAt, ?Carbon $createdAt = null): OutboundMessage
    {
        $id = 'mail_rev_'.Str::lower(Str::random(20));
        OutboundMessage::admin()->insert([
            'id' => $id, 'channel' => 'EMAIL', 'to' => "recuperacao-$id@teste.local", 'template' => 'test.recovery', 'subject' => 'Recuperação',
            'payload' => json_encode(['html' => '<p>Olá</p>', 'text' => 'Olá']), 'status' => $status, 'attempts' => $attempts,
            'lastAttemptAt' => $lastAttemptAt, 'createdAt' => $createdAt ?? Carbon::now(),
        ]);

        return OutboundMessage::admin()->findOrFail($id);
    }

    public function test_falha_ao_enfileirar_nao_prende_o_id_da_tarefa(): void
    {
        $jobs = app(JobsService::class);
        $id = 'recuperacao-'.self::uid();
        $redis = Redis::connection();
        $queue = 'queues:'.JobsService::QUEUE;
        $before = $redis->llen($queue);
        $dispatcher = app(Dispatcher::class);
        $this->mock(Dispatcher::class)->shouldReceive('dispatch')->once()->andReturnUsing(static function ($job) use ($dispatcher) {
            $dispatcher->dispatch($job);
            throw new \RuntimeException('Falha antes de confirmar o envio à fila.');
        });
        try {
            $jobs->enqueue('test.recovery', [], ['jobId' => $id]);
            $this->fail('O envio à fila deveria falhar.');
        } catch (\RuntimeException $e) {
            $this->assertSame('Fila temporariamente indisponível', $e->getMessage());
        } finally {
            $this->app->instance(Dispatcher::class, $dispatcher);
        }
        $this->assertNull($jobs->find($id));
        $this->assertSame($before, $redis->llen($queue));

        // A tentativa seguinte entra na fila, e uma repetida não duplica.
        $jobs->enqueue('test.recovery', [], ['jobId' => $id]);
        $jobs->enqueue('test.recovery', [], ['jobId' => $id]);
        $this->assertSame('waiting', $jobs->find($id)['state']);
        $this->assertSame($before + 1, $redis->llen($queue));
    }

    public function test_falha_ao_gravar_a_conclusao_nao_repete_a_tarefa_ja_feita(): void
    {
        $jobs = app(JobsService::class);
        $manager = Redis::getFacadeRoot();
        // Uma falha isolada é refeita; com o Redis fora por mais tempo, a tarefa termina sem a conclusão gravada.
        foreach (['completed' => 1, 'active' => PHP_INT_MAX] as $state => $failures) {
            $jobs->register('test.recovery', static function () use ($manager, $failures) {
                Redis::shouldReceive('connection')->andReturnUsing(static function () use ($manager, &$failures) {
                    return $failures-- > 0 ? throw new \RedisException('read error on connection') : $manager->connection();
                });

                return ['done' => 1];
            });
            $id = $jobs->enqueue('test.recovery')['id'];
            try {
                $this->assertSame(['done' => 1], $jobs->execute($id, 'test.recovery', [], 0, 3, []));
            } finally {
                Redis::swap($manager);
            }
            $this->assertSame($state, $jobs->find($id)['state']);
        }
    }

    public function test_varredura_reenfileira_o_email_preso_em_envio_so_depois_da_lease(): void
    {
        $now = Carbon::now();
        $stuck = $this->outbound('SENDING', 1, $now->copy()->subMinutes(11), $now->copy()->subMinutes(15));
        $owned = $this->outbound('SENDING', 1, $now->copy()->subMinute(), $now->copy()->subMinutes(15));
        $lost = $this->outbound('QUEUED', 0, null, $now->copy()->subMinutes(5));
        $fresh = $this->outbound('QUEUED', 0, null, $now);
        $exhausted = $this->outbound('SENDING', MailService::MAX_MAIL_ATTEMPTS, $now->copy()->subMinutes(11), $now->copy()->subMinutes(15));

        app(MailService::class)->sweep();

        $jobs = app(JobsService::class);
        $this->assertNotNull($jobs->find("mail-{$stuck->id}-1"), 'envio interrompido (lease vencida) volta para a fila');
        $this->assertNotNull($jobs->find("mail-{$lost->id}-0"), 'job perdido de linha QUEUED antiga é reconstituído');
        $this->assertNull($jobs->find("mail-{$owned->id}-1"), 'envio com lease vigente pertence a outro worker');
        $this->assertNull($jobs->find("mail-{$fresh->id}-0"), 'linha recém-criada ainda tem o job original');
        $this->assertNull($jobs->find("mail-{$exhausted->id}-".MailService::MAX_MAIL_ATTEMPTS));
        $this->assertSame(['FAILED', 'Envio interrompido; limite de tentativas atingido.'], [$exhausted->fresh()->status, $exhausted->fresh()->error]);
        $this->assertSame('SENDING', $owned->fresh()->status);
    }

    public function test_envio_so_reivindica_a_linha_presa_quando_a_lease_venceu(): void
    {
        $now = Carbon::now();
        $owned = $this->outbound('SENDING', 1, $now->copy()->subMinute());
        $mail = app(MailService::class);

        // Lease vigente: o segundo worker não envia nem conta tentativa.
        $mail->deliver(['outboundId' => $owned->id]);
        $this->assertSame(['SENDING', 1], [$owned->fresh()->status, $owned->fresh()->attempts]);

        // Lease vencida: reivindica, conta a tentativa e conclui (SMTP local do ambiente de teste).
        $stuck = $this->outbound('SENDING', 1, $now->copy()->subMinutes(11));
        $mail->deliver(['outboundId' => $stuck->id]);
        $row = $stuck->fresh();
        $this->assertSame(2, $row->attempts);
        $this->assertSame('SENT', $row->status, (string) $row->error);
        $this->assertNotNull($row->sentAt);
    }

    public function test_limpeza_preserva_chave_se_o_armazenamento_falhar_e_nao_tenta_antes_do_prazo(): void
    {
        ['tenant' => $tenant, 'user' => $user] = $this->createTenantWithOwner();
        $key = "exports/{$tenant->id}/expirado.zip";
        $validKey = "exports/{$tenant->id}/valido.zip";
        $make = static fn ($k, $when) => TenantExport::admin()->create(['tenantId' => $tenant->id, 'requestedById' => $user->id, 'status' => 'DONE', 'fileKey' => $k, 'expiresAt' => $when]);
        $expired = $make($key, Carbon::now()->subMinute());
        $valid = $make($validKey, Carbon::now()->addMinute());
        $storage = $this->mock(StorageService::class);
        $storage->shouldReceive('remove')->byDefault();
        $storage->shouldReceive('remove')->with($validKey)->never();
        $storage->shouldReceive('remove')->with($key)->once()->andThrow(new \RuntimeException('indisponível'));
        app(TenantsAdminService::class)->cleanupExports();
        $this->assertSame($key, $expired->fresh()->fileKey);
        $this->assertSame($validKey, $valid->fresh()->fileKey);
    }

    public function test_limpeza_encerra_exportacao_interrompida_e_remove_o_arquivo_vencido(): void
    {
        ['tenant' => $tenant, 'user' => $user] = $this->createTenantWithOwner();
        $now = Carbon::now();
        $export = static fn (array $data) => TenantExport::admin()->create($data + ['tenantId' => $tenant->id, 'requestedById' => $user->id]);
        $deadWorker = $export(['status' => 'RUNNING', 'heartbeatAt' => $now->copy()->subMinutes(61), 'createdAt' => $now->copy()->subHours(2)]);
        $neverBeat = $export(['status' => 'RUNNING', 'createdAt' => $now->copy()->subMinutes(61)]);
        $alive = $export(['status' => 'RUNNING', 'heartbeatAt' => $now->copy()->subMinutes(45), 'createdAt' => $now->copy()->subMinutes(50)]);
        $lostQueue = $export(['status' => 'QUEUED', 'createdAt' => $now->copy()->subHours(2)]);
        $waiting = $export(['status' => 'QUEUED', 'createdAt' => $now->copy()->subMinutes(10)]);
        $storage = app(StorageService::class);
        $key = "exports/{$tenant->id}/".Str::uuid().'.zip';
        $storage->put($key, 'zip sintético', 'application/zip');
        $expired = $export(['status' => 'READY', 'fileKey' => $key, 'expiresAt' => $now->copy()->subMinute(), 'createdAt' => $now->copy()->subDay()]);
        // O ZIP que o worker encerrado deixou pela metade, ainda em partes.
        ['client' => $s3, 'bucket' => $bucket] = $storage->target();
        $half = "exports/{$tenant->id}/{$deadWorker->id}.zip";
        $s3->createMultipartUpload(['Bucket' => $bucket, 'Key' => $half]);
        $pending = static fn () => count($s3->listMultipartUploads(['Bucket' => $bucket, 'Prefix' => $half])['Uploads'] ?? []);
        $this->assertSame(1, $pending());

        $result = app(TenantsAdminService::class)->cleanupExports();

        $this->assertSame(0, $pending());

        $this->assertGreaterThanOrEqual(3, $result['interrupted']);
        $this->assertGreaterThanOrEqual(1, $result['removed']);
        foreach ([$deadWorker, $neverBeat, $lostQueue] as $row) {
            $this->assertSame(['FAILED', 'Exportação interrompida. Solicite uma nova.'], [$row->fresh()->status, $row->fresh()->error]);
            $this->assertNotNull($row->fresh()->finishedAt);
        }
        $this->assertSame('RUNNING', $alive->fresh()->status);
        $this->assertSame('QUEUED', $waiting->fresh()->status);
        $this->assertNull($expired->fresh()->fileKey);
        $this->assertSame('READY', $expired->fresh()->status);
        try {
            $storage->getBuffer($key);
            $this->fail('o objeto vencido deveria sair do armazenamento');
        } catch (\Throwable $e) {
            $this->assertStringContainsString('NoSuchKey', $e->getMessage().($e->getPrevious()?->getMessage() ?? ''));
        }
    }
}
