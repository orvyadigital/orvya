<?php

namespace Tests\Feature;

use App\Core\Jobs\JobsService;
use App\Core\Services\SettingsService;
use App\Core\Services\StorageService;
use App\Core\Shared\Notices;
use App\Core\Support\Crypto;
use App\Models\AuditLog;
use App\Models\GlobalSetting;
use App\Models\OutboundMessage;
use App\Models\Plan;
use App\Models\PlatformNotice;
use App\Models\Session;
use App\Models\WebhookEvent;
use App\Modules\Superadmin\PlatformConfigService;
use App\Modules\Superadmin\RetentionService;
use App\Modules\Superadmin\TenantsAdminService;
use App\Modules\Superadmin\ZipBuilder;
use Closure;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

/** apps/api/test/superadmin-operations.api.test.ts, retention.service.test.ts e crons. */
class SuperadminOperationsTest extends TestCase
{
    public function test_avisos_manutencao_crud_e_dispensa(): void
    {
        $sa = $this->createSuperAdmin();
        $office = $this->createTenantWithOwner();
        $off = ['enabled' => false, 'message' => null, 'blockNonAdminLogin' => false];
        try {
            $this->assertSame(200, $sa['client']->put('/superadmin/settings/maintenance', ['value' => ['enabled' => true, 'message' => 'Voltamos às 18h', 'blockNonAdminLogin' => false]])->status());
            $first = $office['client']->get('/notices')->json('0');
            $this->assertSame('maintenance', $first['id']);
            $this->assertSame('Voltamos às 18h', $first['text']);
            $this->assertFalse($first['dismissible']);
        } finally {
            $sa['client']->put('/superadmin/settings/maintenance', ['value' => $off]);
        }
        $this->assertNotContains('maintenance', array_column($office['client']->get('/notices')->json(), 'id'));
    }

    public function test_avisos_crud_dispensa_e_auditoria(): void
    {
        $sa = $this->createSuperAdmin();
        $office = $this->createTenantWithOwner();
        $input = ['text' => 'Aviso '.self::uid(), 'icon' => 'info-circle', 'color' => 'blue', 'enabled' => true, 'dismissible' => true, 'hasButton' => false, 'buttonText' => '', 'buttonUrl' => '', 'expiresAt' => Carbon::now()->addDay()->toIso8601String()];
        $defaults = Notices::NOTICE_DEFAULTS;
        $body = array_merge($defaults, $input);
        unset($body['id'], $body['createdAt'], $body['updatedAt']);
        $created = $sa['client']->post('/superadmin/notices', $body);
        $this->assertSame(201, $created->status(), $created->getContent());
        $id = $created->json('id');
        $this->assertSame(1, AuditLog::admin()->where('action', 'notice.create')->where('entityId', $id)->count());
        $this->assertContains($id, array_column($office['client']->get('/notices')->json(), 'id'));
        $this->assertSame(204, $office['client']->post("/notices/$id/dismiss")->getStatusCode());
        $this->assertNotContains($id, array_column($office['client']->get('/notices')->json(), 'id'));
        $this->assertSame(204, $sa['client']->del("/superadmin/notices/$id")->getStatusCode());
        $this->assertNull(PlatformNotice::admin()->find($id));
    }

    public function test_novidades_ficam_no_menu_do_app_e_fora_dos_avisos(): void
    {
        $sa = $this->createSuperAdmin();
        $office = $this->createTenantWithOwner();
        $body = array_merge(Notices::NOTICE_DEFAULTS, [
            'placement' => 'CARD', 'title' => 'Novidade '.self::uid(), 'text' => 'Conheça a nova agenda.', 'icon' => 'rocket-launch', 'imageUrl' => 'https://orvya.net/marca/orvya-social.png',
            'hasButton' => true, 'buttonText' => 'Ver agenda', 'buttonUrl' => '/app/calendar', 'expiresAt' => Carbon::now()->addDay()->toIso8601String(),
        ]);
        // O card precisa do título e a imagem, de https; o botão pode abrir uma tela do app.
        $this->assertSame(422, $sa['client']->post('/superadmin/notices', array_merge($body, ['title' => '']))->status());
        $this->assertSame(422, $sa['client']->post('/superadmin/notices', array_merge($body, ['imageUrl' => 'http://orvya.net/x.png']))->status());
        $created = $sa['client']->post('/superadmin/notices', $body);
        $this->assertSame(201, $created->status(), $created->getContent());
        $id = $created->json('id');
        $this->assertSame('CARD', $created->json('placement'));
        $this->assertSame('https://orvya.net/marca/orvya-social.png', $created->json('imageUrl'));
        $this->assertContains($id, array_column($sa['client']->get('/superadmin/notices?placement=CARD')->json(), 'id'));
        $this->assertNotContains($id, array_column($sa['client']->get('/superadmin/notices')->json(), 'id'));
        // No app, fica nos cards do menu e não vira faixa.
        $this->assertNotContains($id, array_column($office['client']->get('/notices')->json(), 'id'));
        $this->assertContains($id, array_column($office['client']->get('/notices/cards')->json(), 'id'));
        $this->assertSame(204, $office['client']->post("/notices/$id/dismiss")->getStatusCode());
        $this->assertNotContains($id, array_column($office['client']->get('/notices/cards')->json(), 'id'));
        $this->assertSame(204, $sa['client']->del("/superadmin/notices/$id")->getStatusCode());
    }

    public function test_novidades_leem_os_artigos_do_blog_do_site(): void
    {
        Cache::forget('sa:blog:articles');
        $site = rtrim((string) config('brand.links.site'), '/');
        Http::fake([
            $site.'/blog/' => Http::response('<div class="directory"><a href="/blog/category/gestao/">Gestão</a><a href="/blog/um-artigo/"><div class="directory-top"><span class="meta-label">Gestão</span></div><div class="directory-main"><h3 class="directory-title">Um artigo</h3><p>Resumo do artigo.</p></div></a></div>'),
            $site.'/blog/page/2/' => Http::response('', 404),
            $site.'/blog/um-artigo/' => Http::response('<html><head><meta name="description" content="Descrição do artigo."><meta property="og:image" content="'.$site.'/marca/social.png"><meta property="article:published_time" content="2026-12-01T10:00:00Z"></head><body><h1>Um artigo</h1><article><img src="data:image/svg+xml,x"><img src="/blog/tela.webp" width="590" height="1280"><img src="/blog/capa.webp" width="1200" height="630"></article></body></html>'),
        ]);
        $sa = $this->createSuperAdmin();
        $list = $sa['client']->get('/superadmin/notices/blog');
        $this->assertSame(200, $list->status(), $list->getContent());
        $this->assertSame([['url' => $site.'/blog/um-artigo/', 'title' => 'Um artigo', 'excerpt' => 'Resumo do artigo.', 'category' => 'Gestão']], $list->json());
        // A capa é a primeira imagem horizontal do texto (ícones e telas de celular ficam de fora).
        $article = $sa['client']->get('/superadmin/notices/blog/article?url='.urlencode($site.'/blog/um-artigo'));
        $this->assertSame(200, $article->status(), $article->getContent());
        $this->assertSame(['url' => $site.'/blog/um-artigo/', 'title' => 'Um artigo', 'excerpt' => 'Descrição do artigo.', 'imageUrl' => $site.'/blog/capa.webp', 'publishedAt' => '2026-12-01T10:00:00Z'], $article->json());
        // Só lê o blog do site.
        $this->assertSame(422, $sa['client']->get('/superadmin/notices/blog/article?url='.urlencode('https://exemplo.com/blog/um-artigo/'))->status());
    }

    public function test_email_lista_sem_conteudo_e_reenvia_so_falha(): void
    {
        $admin = $this->createSuperAdmin('SUPER_ADMIN', ['PLATFORM']);
        $base = ['channel' => 'EMAIL', 'template' => 'generic', 'subject' => 'Assunto de teste', 'payload' => ['html' => '<p>conteudo-secreto</p>', 'text' => 'conteudo-secreto']];
        $failed = OutboundMessage::admin()->create($base + ['to' => 'falha-'.self::uid().'@teste.local', 'status' => 'FAILED', 'error' => 'Servidor recusou', 'attempts' => 5, 'lastAttemptAt' => Carbon::now()]);
        $sent = OutboundMessage::admin()->create($base + ['to' => 'enviado-'.self::uid().'@teste.local', 'status' => 'SENT', 'sentAt' => Carbon::now(), 'attempts' => 1]);
        $list = $admin['client']->get('/superadmin/integrations/smtp/messages?status=FAILED&q='.urlencode($failed->to));
        $this->assertSame(200, $list->status(), $list->getContent());
        $this->assertCount(1, $list->json('data'));
        $this->assertSame($failed->id, $list->json('data.0.id'));
        $this->assertStringNotContainsString('conteudo-secreto', $list->getContent());
        $this->assertSame(200, $admin['client']->post("/superadmin/integrations/smtp/messages/{$failed->id}/retry")->status());
        $this->assertLessThan(5, OutboundMessage::admin()->findOrFail($failed->id)->attempts);
        $this->assertSame(1, AuditLog::admin()->where('action', 'system.mail.retry')->where('entityId', $failed->id)->where('actorId', $admin['user']->id)->count());
        $this->assertSame('MAIL_NOT_FAILED', $admin['client']->post("/superadmin/integrations/smtp/messages/{$sent->id}/retry")->json('error.code'));
        $this->assertSame(403, $this->createSuperAdmin('SUPER_ADMIN', ['BILLING'])['client']->get('/superadmin/integrations/smtp/messages')->status());
        $this->assertSame(403, $this->createSuperAdmin('SUPPORT', ['PLATFORM'])['client']->post("/superadmin/integrations/smtp/messages/{$failed->id}/retry")->status());
    }

    public function test_ips_autorizados_lista_antiga_e_formato(): void
    {
        $settings = app(SettingsService::class);
        $admin = $this->createSuperAdmin();
        $legacy = 'billing.efi.webhookIpAllowlist';
        $settings->set($legacy, ['198.51.100.9']);
        try {
            $view = $admin['client']->get('/superadmin/settings')->json('billing\.webhookIps') ?? $admin['client']->get('/superadmin/settings')->json()['billing.webhookIps'];
            $this->assertSame('default', $view['source']);
            $this->assertSame(['198.51.100.9'], $view['value']['efi']);
            foreach (['nao-e-ip', '999.8.7.6', '198.51.100.9/33', '2001:db8::/129', 'deadbeef'] as $invalid) {
                $refused = $admin['client']->put('/superadmin/settings/billing.webhookIps', ['value' => ['asaas' => ['203.0.113.1', $invalid], 'efi' => []]]);
                $this->assertSame(422, $refused->status());
                $this->assertSame([['path' => 'value.asaas.1', 'message' => "“{$invalid}” não é um endereço nem uma faixa de IP."]], $refused->json('error.details.fieldErrors'));
            }
            $this->assertSame(200, $admin['client']->put('/superadmin/settings/billing.webhookIps', ['value' => ['asaas' => ['203.0.113.0/24'], 'efi' => []]])->status());
            $this->assertSame(['203.0.113.0/24'], $settings->webhookAllowlist('asaas'));
            $this->assertSame(1, AuditLog::admin()->where('action', 'setting.update')->where('entityId', 'billing.webhookIps')->where('actorId', $admin['user']->id)->count());
        } finally {
            $settings->remove('billing.webhookIps');
            $settings->remove($legacy);
        }
    }

    public function test_smtp_pela_rota_generica_exige_o_mesmo_esquema_e_area(): void
    {
        config(['orvya.smtp.host' => null]);
        $platform = $this->createSuperAdmin('SUPER_ADMIN', ['PLATFORM'])['client'];
        $operations = $this->createSuperAdmin('SUPER_ADMIN', ['OPERATIONS'])['client'];
        $path = '/superadmin/settings/mail.smtp';
        $input = ['host' => 'smtp.invalid', 'port' => 70000, 'security' => 'inválida', 'fromName' => 'Teste', 'fromEmail' => 'invalido'];
        $before = GlobalSetting::admin()->find('mail.smtp')?->getAttributes();
        $operations->put($path, ['value' => $input])->assertForbidden();
        $platform->put($path, ['value' => $input])->assertUnprocessable();
        $this->assertSame($before, GlobalSetting::admin()->find('mail.smtp')?->getAttributes());
    }

    public function test_smtp_de_outro_servidor_ou_usuario_pede_a_senha_dele(): void
    {
        config(['orvya.smtp.host' => null]);
        $sa = $this->createSuperAdmin()['client'];
        $settings = app(SettingsService::class);
        $keys = ['mail.smtp', 'mail.smtp.lastTest'];
        $before = GlobalSetting::admin()->whereIn('key', $keys)->get()->keyBy('key');
        $input = ['host' => 'smtp.invalid', 'port' => 587, 'security' => 'STARTTLS', 'user' => 'envio', 'password' => null, 'fromName' => 'Teste', 'fromEmail' => 'envio@exemplo.com.br'];
        $put = static fn (array $change) => $sa->put('/superadmin/integrations/smtp', $change + $input);
        try {
            $put(['password' => 'senha-de-teste'])->assertOk()->assertJsonPath('value.passwordSet', true);
            $settings->set('mail.smtp.lastTest', ['ok' => true, 'at' => '2027-01-02T12:00:00Z']);
            foreach ([['host' => 'outro.invalid'], ['user' => 'outra-conta']] as $change) {
                $put($change)->assertStatus(422)->assertJsonPath('error.details.fieldErrors.0.path', 'password');
            }
            $put(['fromName' => 'Outro nome'])->assertOk()->assertJsonPath('value.passwordSet', true);
            $this->assertNotNull(GlobalSetting::admin()->find('mail.smtp.lastTest'));
            // Servidor sem usuário não usa senha, e a do anterior não vai para ele.
            $put(['host' => 'outro.invalid', 'user' => null])->assertOk()->assertJsonPath('value.passwordSet', false);
            $this->assertNull(GlobalSetting::admin()->find('mail.smtp.lastTest'));
        } finally {
            foreach ($keys as $key) {
                if (isset($before[$key])) {
                    $settings->set($key, $before[$key]->value, $before[$key]->updatedBy);
                } else {
                    $settings->remove($key);
                }
            }
        }
    }

    public function test_signup_nao_regrava_a_regra_comercial_sem_acesso_a_area(): void
    {
        $platform = $this->createSuperAdmin('SUPER_ADMIN', ['PLATFORM'])['client'];
        $billing = $this->createSuperAdmin('SUPER_ADMIN', ['BILLING'])['user'];
        $settings = app(SettingsService::class);
        $keys = ['billing.general', 'signup.enabled', 'signup.trialPlanCode', 'signup.trialDays', 'signup.trialEnabled'];
        $before = GlobalSetting::admin()->whereIn('key', $keys)->get()->keyBy('key');
        $path = '/superadmin/settings/signup';
        $input = ['enabled' => false, 'trialPlanCode' => Plan::admin()->where('isActive', true)->firstOrFail()->code];
        try {
            $settings->set('billing.general', ['firstDueDays' => 7], $billing->id);
            $platform->put($path, ['value' => $input + ['trialFallbackPlanCode' => $input['trialPlanCode']]])->assertForbidden();
            $platform->put($path, ['value' => $input + ['trialFallbackPlanCode' => null]])->assertOk();
            $platform->put($path, ['value' => ['enabled' => true]])->assertOk()
                ->assertJsonPath('value.enabled', true)->assertJsonPath('value.trialPlanCode', $input['trialPlanCode']);
            $rule = GlobalSetting::admin()->findOrFail('billing.general');
            $this->assertSame(['firstDueDays' => 7], $rule->value);
            $this->assertSame($billing->id, $rule->updatedBy);
        } finally {
            foreach ($keys as $key) {
                if (isset($before[$key])) {
                    $settings->set($key, $before[$key]->value, $before[$key]->updatedBy);
                } else {
                    $settings->remove($key);
                }
            }
        }
    }

    public function test_regra_de_cobranca_sem_numero_e_recusada_e_zero_digitado_vale(): void
    {
        $sa = $this->createSuperAdmin()['client'];
        $settings = app(SettingsService::class);
        $before = GlobalSetting::admin()->find('billing.general');
        $path = '/superadmin/settings/billing.general';
        try {
            $settings->set('billing.general', ['fine' => 2, 'interest' => 1]);
            $value = $sa->get('/superadmin/settings')->json()['billing.general']['value'];
            foreach (['firstDueDays', 'minProrationValue', 'fine', 'interest'] as $field) {
                $sa->put($path, ['value' => [$field => null] + $value])->assertStatus(422)
                    ->assertJsonPath('error.details.fieldErrors', [['path' => "value.$field", 'message' => 'Informe um número.']]);
            }
            $this->assertSame(['fine' => 2, 'interest' => 1], GlobalSetting::admin()->findOrFail('billing.general')->value);
            $sa->put($path, ['value' => ['fine' => 0] + $value])->assertOk();
            $saved = GlobalSetting::admin()->findOrFail('billing.general')->value;
            $this->assertSame([0, 1, 1], [$saved['fine'], $saved['interest'], $saved['firstDueDays']]);
        } finally {
            if ($before) {
                $settings->set('billing.general', $before->value, $before->updatedBy);
            } else {
                $settings->remove('billing.general');
            }
        }
    }

    public function test_saude_dos_servicos_no_painel_e_paginas_tecnicas_removidas(): void
    {
        $admin = $this->createSuperAdmin();
        $dashboard = $admin['client']->get('/superadmin/dashboard');
        $this->assertSame(200, $dashboard->status(), $dashboard->getContent());
        $services = collect($dashboard->json('services'))->keyBy('key');
        foreach (['api', 'database', 'redis', 'worker', 'scheduler', 'storage', 'mail'] as $key) {
            $this->assertContains($services[$key]['status'] ?? null, ['ok', 'warning', 'error', 'off'], $key);
        }
        $this->assertSame('ok', $services['database']['status']);
        $this->assertNotNull($dashboard->json('version.app'));
        foreach (['/superadmin/system/jobs', '/superadmin/database', '/superadmin/ops/servers', '/superadmin/app-version'] as $path) {
            $this->assertSame(404, $admin['client']->get($path)->status(), $path);
        }
    }

    public function test_testes_de_integracao_exigem_escrita(): void
    {
        $support = $this->createSuperAdmin('SUPPORT', ['PLATFORM']);
        $this->assertSame(403, $support['client']->post('/superadmin/integrations/smtp/test', ['to' => 'a@b.co'])->status());
        $this->assertSame(403, $support['client']->post('/superadmin/integrations/storage/test')->status());
    }

    public function test_crons_com_mesmos_nomes_e_padroes(): void
    {
        $crons = array_column(app(JobsService::class)->listCrons(), 'pattern', 'name');
        $this->assertSame('45 4 * * *', $crons['retention.purge']);
        $this->assertSame('0 5 * * *', $crons['tenants.purge']);
        $this->assertSame('*/15 * * * *', $crons['exports.cleanup']);
        foreach (['tenants.export', 'asaas.webhook.register', 'storage.copy'] as $job) {
            $this->assertContains($job, app(JobsService::class)->handlerNames());
        }
    }

    public function test_retencao_preserva_em_processamento_e_audita(): void
    {
        $old = Carbon::now()->subDays(400);
        $make = fn (string $status) => WebhookEvent::admin()->create(['provider' => 'ASAAS', 'externalId' => 'evt_'.self::uid(), 'eventType' => 'TESTE', 'payload' => [], 'status' => $status, 'receivedAt' => $old]);
        $done = $make('PROCESSED');
        $failed = $make('FAILED');
        $user = $this->createSuperAdmin();
        $sessionId = hash('sha256', self::uid());
        Session::admin()->create(['id' => $sessionId, 'kind' => 'APP', 'userId' => $user['user']->id, 'expiresAt' => $old, 'absoluteExpiresAt' => $old]);
        $result = app(RetentionService::class)->purge();
        $this->assertSame(0, $result['failed']);
        $this->assertArrayNotHasKey('auditLogs', $result);
        $this->assertNull(WebhookEvent::admin()->find($done->id));
        $this->assertNotNull(WebhookEvent::admin()->find($failed->id));
        $this->assertNull(Session::admin()->find($sessionId));
        $this->assertGreaterThan(0, AuditLog::admin()->where('action', 'retention.purge')->where('createdAt', '>=', Carbon::now()->subMinute())->count());
    }

    public function test_retencao_respeita_o_instante_limite_independente_do_fuso(): void
    {
        $settings = $this->mock(SettingsService::class);
        $settings->shouldReceive('invalidate')->with('retention');
        $settings->shouldReceive('get')->with('retention', [])->andReturn(['webhookDays' => 14]);
        $now = Carbon::parse('2026-11-26T19:00:00+09:00');
        $limit = $now->copy()->utc()->subDays(14);
        $make = static fn (Carbon $at) => WebhookEvent::admin()->create(['provider' => 'ASAAS', 'externalId' => 'evt_'.self::uid(), 'eventType' => 'TESTE', 'payload' => [], 'status' => 'PROCESSED', 'receivedAt' => $at]);
        $expired = $make($limit->copy()->subSecond());
        $boundary = $make($limit);
        $within = $make($limit->copy()->addMinute());
        app(RetentionService::class)->purge($now);
        $this->assertNull($expired->fresh());
        $this->assertNotNull($boundary->fresh());
        $this->assertNotNull($within->fresh());
    }

    public function test_retencao_legada_invalida_nao_antecipa_expurgo(): void
    {
        $settings = $this->mock(SettingsService::class);
        $settings->shouldReceive('invalidate')->with('retention');
        $settings->shouldReceive('get')->with('retention', [])->andReturn(['webhookDays' => 'inválido']);
        $this->expectException(\UnexpectedValueException::class);
        app(RetentionService::class)->purge();
    }

    public function test_zip_le_com_zip_archive(): void
    {
        $zip = new ZipBuilder;
        $zip->add('data/a.txt', 'conteúdo');
        $zip->add('manifest.json', '{}');
        $path = tempnam(sys_get_temp_dir(), 'zip');
        file_put_contents($path, $zip->toBuffer());
        $archive = new \ZipArchive;
        $this->assertTrue($archive->open($path) === true);
        $this->assertSame('conteúdo', $archive->getFromName('data/a.txt'));
        $archive->close();
        unlink($path);
    }

    public function test_zip_em_fluxo_passa_dos_limites_do_formato_comum(): void
    {
        $path = tempnam(sys_get_temp_dir(), 'zip');
        $file = fopen($path, 'wb');
        $zip = new ZipBuilder(static function (string $bytes) use ($file) {
            fwrite($file, $bytes);
        });
        // O campo comum da quantidade vai até 65.535.
        for ($i = 0; $i <= 65535; $i++) {
            $zip->add("files/$i.txt", ['conteúdo ', (string) $i]);
        }
        $zip->finish();
        fclose($file);
        $archive = new \ZipArchive;
        $this->assertTrue($archive->open($path) === true);
        $this->assertSame(65536, $archive->numFiles);
        $this->assertSame('conteúdo 65535', $archive->getFromName('files/65535.txt'));
        $archive->close();
        unlink($path);

        // Com mais de 4 GB, o campo comum fica em 0xFFFFFFFF e o valor vai nos de 64 bits.
        $big = 5 * 1024 ** 3;
        $local = ZipBuilder::localHeader('a', 0, $big - 1, $big);
        $this->assertSame(['packed' => 0xFFFFFFFF, 'size' => 0xFFFFFFFF], unpack('Vpacked/Vsize', substr($local, 18, 8)));
        $this->assertSame(['size' => $big, 'packed' => $big - 1], unpack('Psize/Ppacked', substr($local, -16)));
        $central = ZipBuilder::centralHeader('a', 0, 10, 20, $big);
        $this->assertSame(['offset' => 0xFFFFFFFF], unpack('Voffset', substr($central, 42, 4)));
        $this->assertSame(['size' => 20, 'packed' => 10, 'offset' => $big], unpack('Psize/Ppacked/Poffset', substr($central, -24)));
        $end = ZipBuilder::endRecords(3, 200, $big);
        $this->assertSame(['entries' => 3, 'size' => 200, 'offset' => $big], unpack('Pentries/Psize/Poffset', substr($end, 32, 24)));
        $this->assertSame(['record' => $big + 200], unpack('Precord', substr($end, 64, 8)));
        $this->assertSame(22, strlen(ZipBuilder::endRecords(3, 200, 300)));
    }

    public function test_envio_em_partes_grava_o_arquivo_inteiro_ou_nada(): void
    {
        $storage = app(StorageService::class);
        $storage->ensureBucket();
        $key = 'platform/testes/'.self::uid().'.bin';
        $block = random_bytes(1024 * 1024);
        try {
            // 17 MB: uma parte cheia e o resto, lidos de volta em três faixas.
            $size = $storage->upload($key, 'application/octet-stream', static function (Closure $write) use ($block) {
                for ($i = 0; $i < 17; $i++) {
                    $write($block);
                }
            });
            $this->assertSame([17 * strlen($block), $size], [$size, $storage->size($key)]);
            $chunks = iterator_to_array($storage->chunks($key, $size), false);
            $this->assertCount(3, $chunks);
            $this->assertTrue(implode('', $chunks) === str_repeat($block, 17));
            unset($chunks);

            try {
                $storage->upload("$key.parcial", 'application/octet-stream', static function (Closure $write) use ($block) {
                    $write(str_repeat($block, 17));
                    throw new \RuntimeException('interrompido');
                });
                $this->fail('a falha deveria chegar a quem enviou');
            } catch (\RuntimeException $e) {
                $this->assertSame('interrompido', $e->getMessage());
            }
            $this->assertNull($storage->find("$key.parcial"));
            ['client' => $s3, 'bucket' => $bucket] = $storage->target();
            $this->assertSame([], $s3->listMultipartUploads(['Bucket' => $bucket, 'Prefix' => "$key.parcial"])['Uploads'] ?? []);
        } finally {
            $storage->remove($key);
        }
    }

    public function test_trocar_de_bucket_guarda_o_anterior_ate_copiar_os_arquivos_dele(): void
    {
        $settings = app(SettingsService::class);
        $storage = new class($settings) extends StorageService
        {
            /** Excluído depois de listado, durante a cópia. */
            public ?string $vanishing = null;

            public function find(string $key, ?array $from = null): ?array
            {
                if ($key === $this->vanishing) {
                    $this->remove($key, $from);
                }

                return parent::find($key, $from);
            }
        };
        app()->instance(StorageService::class, $storage);
        $sa = $this->createSuperAdmin()['client'];
        $tenant = $this->createTenantWithOwner()['tenant'];
        $purged = $this->createTenantWithOwner()['tenant'];
        $purged->update(['purgedAt' => Carbon::now()]);
        $due = $this->createTenantWithOwner()['tenant'];
        $due->update(['deletedAt' => Carbon::now()->subDays(40), 'purgeScheduledAt' => Carbon::now()->subMinute()]);
        $local = $storage->local();
        [$old, $new] = ['orvya-antigo-'.self::uid(), 'orvya-novo-'.self::uid()];
        foreach ([$old, $new] as $bucket) {
            $local['client']->createBucket(['Bucket' => $bucket]);
        }
        $save = static fn (string $bucket, bool $copy) => $sa->put('/superadmin/integrations/storage', [
            'endpoint' => config('orvya.s3.endpoint'), 'region' => config('orvya.s3.region'), 'bucket' => $bucket, 'accessKeyId' => config('orvya.s3.key'),
            'secretAccessKey' => config('orvya.s3.secret'), 'forcePathStyle' => true, 'copyExisting' => $copy,
        ]);
        $copy = static function () {
            app(PlatformConfigService::class)->copyStorage(GlobalSetting::admin()->find(PlatformConfigService::STORAGE_COPY_KEY)->value['jobId']);
        };
        $file = "tenants/{$tenant->id}/documents/contrato.txt";
        $erased = "tenants/{$purged->id}/documents/apagado.txt";
        $removed = "tenants/{$tenant->id}/documents/excluido.txt";
        $vanishing = "tenants/{$tenant->id}/documents/some.txt";
        $forgotten = "tenants/{$due->id}/documents/antigo.txt";
        try {
            $storage->put($removed, 'do MinIO', 'text/plain');
            $save($old, false)->assertOk()->assertJsonPath('previousBucket', null);
            // O MinIO da instalação também pode ser copiado depois: o que é excluído sai dele.
            $storage->remove($removed);
            $this->assertNull($storage->find($removed, $local));
            $storage->put($vanishing, 'some', 'text/plain');
            $storage->put($forgotten, 'antigo', 'text/plain');
            $storage->put($file, 'contrato', 'text/plain');
            $storage->put($erased, 'apagado', 'text/plain');
            $storage->put($removed, 'excluído', 'text/plain');
            $sa->post('/superadmin/integrations/storage/copy', ['previous' => true])->assertStatus(422)->assertJsonPath('error.code', 'STORAGE_NO_PREVIOUS');

            $save($new, true)->assertOk()->assertJsonPath('bucket', $new)->assertJsonPath('previousBucket', $old)->assertJsonPath('copy.from', $old);
            $this->assertNull($storage->find($file));
            // Com a cópia na fila, outra troca é recusada antes de mudar a conexão.
            $save($old, false)->assertStatus(409)->assertJsonPath('error.code', 'STORAGE_COPY_RUNNING');
            // Excluído depois da troca, sai também do bucket anterior, e a cópia não o traz de volta.
            $storage->remove($removed);
            $this->assertNull($storage->find($removed, ['bucket' => $old] + $local));
            // Na exclusão definitiva do escritório, também vai o que só existe no bucket anterior.
            app(TenantsAdminService::class)->purge($due->id);
            $this->assertNull($storage->find($forgotten, ['bucket' => $old] + $local));

            // O processo da cópia morreu sem gravar o fim: a tela não fica esperando por ele.
            $queued = GlobalSetting::admin()->find(PlatformConfigService::STORAGE_COPY_KEY)->value;
            $settings->set(PlatformConfigService::STORAGE_COPY_KEY, ['status' => 'RUNNING', 'jobId' => 'storage-copy-interrompida'] + $queued);
            $sa->get('/superadmin/integrations')->assertOk()->assertJsonPath('storage.copy.status', 'FAILED');
            $settings->set(PlatformConfigService::STORAGE_COPY_KEY, $queued);

            // Cópia que falha mantém a conexão anterior, para repetir.
            $previous = GlobalSetting::admin()->find(PlatformConfigService::STORAGE_PREVIOUS_KEY)->value;
            $settings->set(PlatformConfigService::STORAGE_PREVIOUS_KEY, ['secretAccessKeyEnc' => Crypto::encrypt('chave-errada')] + $previous);
            $copy();
            $failed = $sa->get('/superadmin/integrations')->assertOk()->assertJsonPath('storage.copy.status', 'FAILED')->assertJsonPath('storage.previousBucket', $old);
            $this->assertStringNotContainsString('secretAccessKeyEnc', $failed->getContent());

            $settings->set(PlatformConfigService::STORAGE_PREVIOUS_KEY, $previous);
            $sa->post('/superadmin/integrations/storage/copy', ['previous' => true])->assertOk()->assertJsonPath('copy.from', $old);
            $storage->vanishing = $vanishing;
            $copy();
            $sa->get('/superadmin/integrations')->assertOk()->assertJsonPath('storage.copy.status', 'DONE')->assertJsonPath('storage.copy.copied', 1)->assertJsonPath('storage.previousBucket', null);
            $this->assertSame('contrato', $storage->getBuffer($file));
            $this->assertNull($storage->find($erased));
            $this->assertNotNull($storage->find($file, ['bucket' => $old] + $local));

            // Sem copiar na troca, a conexão anterior também fica guardada, até voltar ao MinIO.
            $save($old, false)->assertOk()->assertJsonPath('previousBucket', $new);
            $sa->del('/superadmin/integrations/storage')->assertOk()->assertJsonPath('previousBucket', null);
            $this->assertNull(GlobalSetting::admin()->find(PlatformConfigService::STORAGE_PREVIOUS_KEY));
        } finally {
            foreach ([StorageService::STORAGE_SETTING_KEY, StorageService::STORAGE_SETTING_KEY.'.lastTest', PlatformConfigService::STORAGE_COPY_KEY, PlatformConfigService::STORAGE_PREVIOUS_KEY] as $key) {
                $settings->remove($key);
            }
            foreach ([$old, $new] as $bucket) {
                $at = ['bucket' => $bucket] + $local;
                foreach ($storage->list('', null, $at)['items'] as $object) {
                    $storage->remove($object['key'], $at);
                }
                $local['client']->deleteBucket(['Bucket' => $bucket]);
            }
        }
    }
}
