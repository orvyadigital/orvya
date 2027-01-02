<?php

namespace Tests\Feature;

use App\Core\Context\Ctx;
use App\Core\Jobs\JobsService;
use App\Core\Services\SettingsService;
use App\Core\Services\StorageService;
use App\Core\Support\Crypto;
use App\Models\Alert;
use App\Models\Tenant;
use App\Models\WebhookEvent;
use App\Models\WhatsAppConnection;
use App\Models\WhatsAppConversation;
use App\Models\WhatsAppMessage;
use App\Models\WhatsAppTemplate;
use App\Modules\Tenants\PlanLimitsService;
use App\Modules\WhatsApp\MediaService;
use App\Modules\WhatsApp\MetaClient;
use App\Modules\WhatsApp\MetaException;
use App\Modules\WhatsApp\ReminderTemplates;
use App\Modules\WhatsApp\ReplyAssistant;
use App\Modules\WhatsApp\TemplatesService;
use App\Modules\WhatsApp\WhatsAppPlatform;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

/** Números de WhatsApp dos escritórios: aplicativo da plataforma, liberação, conexão pela Meta, limite do plano e eventos. */
class WhatsAppConexaoTest extends TestCase
{
    use WhatsAppFixtures;

    /** Graph API de uma conexão que dá certo. @param array<string, mixed> $phone */
    private function meta(string $wabaId, array $phone, array $scopes = ['whatsapp_business_management', 'whatsapp_business_messaging'], array $apps = []): void
    {
        Http::fake([
            '*/oauth/access_token*' => Http::response(['access_token' => 'token-do-escritorio']),
            '*/debug_token*' => Http::response(['data' => ['is_valid' => true, 'app_id' => self::APP_ID, 'scopes' => $scopes, 'granular_scopes' => [['scope' => 'whatsapp_business_management', 'target_ids' => [$wabaId]]]]]),
            '*/phone_numbers*' => Http::response(['data' => [$phone]]),
            '*/subscribed_apps*' => static fn (Request $r) => Http::response($r->method() === 'GET' ? ['data' => $apps] : ['success' => true]),
            '*' => Http::response(['success' => true]),
        ]);
    }

    /** @return array<string, mixed> */
    private static function phone(bool $coexistence = true): array
    {
        return ['id' => self::digits(), 'display_phone_number' => '+55 11 4000-0000', 'verified_name' => 'Escritório Teste', 'is_on_biz_app' => $coexistence, 'platform_type' => $coexistence ? 'CLOUD_API' : 'NOT_APPLICABLE'];
    }

    private const CODE = ['code' => 'codigo-da-janela-da-meta'];

    public function test_configuracao_guarda_os_segredos_cifrados_e_so_mostra_o_fim_deles(): void
    {
        Http::fake(['*/oauth/access_token*' => Http::response(['access_token' => 'token-do-aplicativo'])]);
        $sa = $this->createSuperAdmin();
        $body = ['appId' => self::APP_ID, 'configId' => self::CONFIG_ID, 'appSecret' => $this->appSecret, 'transcriptionKey' => 'sk-teste-abcd', 'release' => 'OFF', 'tenantIds' => []];
        $r = $sa['client']->put('/superadmin/integrations/whatsapp', $body)->assertOk()->assertJsonPath('lastTest.ok', true);
        $this->assertStringNotContainsString($this->appSecret, (string) $r->getContent());
        $this->assertStringNotContainsString('sk-teste-abcd', (string) $r->getContent());
        $sa['client']->get('/superadmin/integrations')->assertOk()->assertJsonPath('whatsapp.configured', true)->assertJsonPath('whatsapp.secretMasked', '••••cdef')->assertJsonPath('whatsapp.transcriptionMasked', '••••abcd');

        // Segredo em branco mantém o salvo; aplicativo trocado exige o segredo dele.
        $sa['client']->put('/superadmin/integrations/whatsapp', ['appSecret' => null, 'transcriptionKey' => null, 'release' => 'ALL'] + $body)->assertOk();
        $this->assertSame($this->appSecret, app(WhatsAppPlatform::class)->credentials()['appSecret']);
        $sa['client']->put('/superadmin/integrations/whatsapp', ['appSecret' => null, 'appId' => '900000000000009'] + $body)->assertStatus(422);
        $this->createSuperAdmin('SUPPORT')['client']->put('/superadmin/integrations/whatsapp', $body)->assertStatus(403);
    }

    public function test_o_aplicativo_passa_a_mandar_os_eventos_ao_orvya(): void
    {
        $this->platform();
        $url = 'https://outro.exemplo.com.br/webhooks/whatsapp';
        $sent = [];
        Http::fake(['*/subscriptions*' => static function (Request $r) use (&$url, &$sent) {
            if ($r->method() === 'POST') {
                $sent = $r->data();
                $url = $sent['callback_url'];

                return Http::response(['success' => true]);
            }

            return Http::response(['data' => [['object' => 'whatsapp_business_account', 'callback_url' => $url, 'active' => true, 'fields' => [['name' => 'messages', 'version' => 'v27.0'], ['name' => 'flows', 'version' => 'v27.0']]]]]);
        }]);
        $this->createSuperAdmin('SUPPORT')['client']->post('/superadmin/integrations/whatsapp/webhook')->assertStatus(403);
        $this->assertSame([], $sent);

        $r = $this->createSuperAdmin()['client']->post('/superadmin/integrations/whatsapp/webhook')->assertOk()->assertJsonPath('appWebhook.url', WhatsAppPlatform::callbackUrl());
        $this->assertStringNotContainsString('verificacao-de-teste', (string) $r->getContent());
        $this->assertSame([WhatsAppPlatform::callbackUrl(), 'verificacao-de-teste'], [$sent['callback_url'], $sent['verify_token']]);
        // O que o aplicativo já assinava continua, junto do que o Orvya precisa.
        foreach (['flows', 'messages', 'history', 'account_update', 'message_template_status_update'] as $field) {
            $this->assertContains($field, explode(',', $sent['fields']));
        }
    }

    public function test_so_aparece_para_quem_tem_a_funcao_no_plano_e_foi_liberado(): void
    {
        $a = $this->office();
        $b = $this->office();
        $this->platform('OFF');
        $a['client']->get('/whatsapp/connections')->assertStatus(403)->assertJsonPath('error.code', 'FEATURE_DISABLED');
        $this->platform('SELECTED', [$a['tenant']->id]);
        $a['client']->get('/whatsapp/connections')->assertOk()->assertJsonPath('limit', 2)->assertJsonPath('used', 0);
        $b['client']->get('/whatsapp/connections')->assertStatus(403);
        $this->platform('ALL');
        $b['client']->get('/whatsapp/connections')->assertOk();
        $this->setPlanFunctions($b['tenant']->id, ['whatsapp' => false]);
        $b['client']->get('/whatsapp/connections')->assertStatus(403);
    }

    public function test_so_administrador_conecta(): void
    {
        $this->platform();
        $t = $this->office();
        $member = $this->addMember($t['tenant']->id, 'AUTONOMOUS_LAWYER');
        $member['client']->get('/whatsapp/connections')->assertStatus(403);
        $member['client']->post('/whatsapp/connections', self::CODE)->assertStatus(403);
    }

    public function test_conecta_em_coexistencia_sem_ativar_o_numero_de_novo(): void
    {
        $this->platform();
        $t = $this->office();
        $waba = self::digits();
        $phone = self::phone();
        $this->meta($waba, $phone);
        $r = $t['client']->post('/whatsapp/connections', self::CODE + ['wabaId' => $waba, 'phoneNumberId' => $phone['id']])->assertSuccessful()
            ->assertJsonPath('mode', 'COEXISTENCE')->assertJsonPath('status', 'ACTIVE')->assertJsonPath('aiMode', 'SUGGEST');
        $this->assertStringNotContainsString('token-do-escritorio', (string) $r->getContent());

        $row = WhatsAppConnection::admin()->findOrFail($r->json('id'));
        $this->assertSame('token-do-escritorio', Crypto::decrypt($row->tokenEnc));
        Http::assertSent(static fn (Request $q) => $q->method() === 'POST' && str_contains($q->url(), "/$waba/subscribed_apps") && $q['override_callback_uri'] === WhatsAppPlatform::callbackUrl());
        // `/register` tiraria o número do aplicativo do celular.
        Http::assertNotSent(static fn (Request $q) => str_contains($q->url(), '/register'));
    }

    public function test_recusa_autorizacao_incompleta_e_numero_que_outro_sistema_usa(): void
    {
        $this->platform();
        $t = $this->office();
        $waba = self::digits();
        $this->meta($waba, self::phone(), ['whatsapp_business_management']);
        $t['client']->post('/whatsapp/connections', self::CODE)->assertStatus(422)->assertJsonPath('error.code', 'WHATSAPP_SCOPES');
        $this->assertSame(0, WhatsAppConnection::admin()->where('tenantId', $t['tenant']->id)->count());
    }

    public function test_nao_toma_o_numero_ligado_a_outro_sistema(): void
    {
        $this->platform();
        $t = $this->office();
        $waba = self::digits();
        $this->meta($waba, self::phone(), apps: [['whatsapp_business_api_data' => ['id' => self::APP_ID], 'override_callback_uri' => 'https://outro-sistema.test/eventos']]);
        $t['client']->post('/whatsapp/connections', self::CODE)->assertStatus(409)->assertJsonPath('error.code', 'WHATSAPP_IN_USE');
        Http::assertNotSent(static fn (Request $q) => $q->method() === 'POST' && str_contains($q->url(), '/subscribed_apps'));
    }

    public function test_limite_do_plano_e_numero_de_outro_escritorio(): void
    {
        $this->platform();
        $a = $this->office(1);
        $waba = self::digits();
        $phone = self::phone();
        $this->number($a, ['phoneNumberId' => $phone['id']]);
        $this->meta($waba, $phone);

        $b = $this->office(1);
        $b['client']->post('/whatsapp/connections', self::CODE)->assertStatus(409)->assertJsonPath('error.code', 'WHATSAPP_OTHER_OFFICE');
        $this->number($b);
        $b['client']->post('/whatsapp/connections', self::CODE)->assertStatus(402)->assertJsonPath('error.code', 'PLAN_LIMIT_REACHED');
        // Reconectar o próprio número não gasta outra vaga.
        $a['client']->post('/whatsapp/connections', self::CODE)->assertSuccessful();
        $this->assertSame(1, WhatsAppConnection::admin()->where('tenantId', $a['tenant']->id)->count());
    }

    public function test_plano_menor_suspende_o_numero_mais_novo_e_o_maior_devolve(): void
    {
        $this->platform();
        $t = $this->office(2);
        $old = $this->number($t, ['connectedAt' => now()->subDays(5)]);
        $new = $this->number($t);
        $conversation = $this->conversation($new);

        $this->setPlanFunctions($t['tenant']->id, ['whatsapp' => true])->update(['whatsappNumbers' => 1]);
        $this->assertSame(1, app(PlanLimitsService::class)->reconcileWhatsapp($t['tenant']->id)['suspended']);
        $this->assertFalse($old->refresh()->suspended);
        $this->assertTrue($new->refresh()->suspended);
        Http::fake();
        $t['client']->post("/whatsapp/conversations/{$conversation->id}/messages", ['clientId' => 'tela-0001', 'body' => 'Olá'])->assertStatus(402)->assertJsonPath('error.code', 'PLAN_LIMIT_REACHED');
        Http::assertNothingSent();
        // Continua recebendo.
        $this->deliver($new, 'messages', ['messages' => [self::textMessage('5511987654321', 'Alguém aí?')]]);
        $this->assertSame(2, $conversation->refresh()->unreadCount);

        $this->setPlanFunctions($t['tenant']->id, ['whatsapp' => true])->update(['whatsappNumbers' => 5]);
        app(PlanLimitsService::class)->reconcileWhatsapp($t['tenant']->id);
        $this->assertFalse($new->refresh()->suspended);
    }

    public function test_conferencia_do_endereco_e_assinatura_dos_eventos(): void
    {
        $this->platform();
        $c = $this->number($this->office());
        $this->get('/api/v1/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=verificacao-de-teste&hub.challenge=12345')->assertOk()->assertSee('12345');
        $this->get('/api/v1/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=errado&hub.challenge=12345')->assertStatus(403);

        $body = self::change($c, 'messages', ['messages' => [self::textMessage('5511987654321', 'Oi')]]);
        $this->webhook($body, 'sha256='.str_repeat('0', 64))->assertStatus(401);
        $this->webhook($body, '')->assertStatus(401);
        $this->assertSame(0, WebhookEvent::admin()->where('externalId', 'like', $c->id.':%')->count());
    }

    public function test_evento_repetido_vale_uma_vez_e_o_conteudo_nao_fica_guardado(): void
    {
        $this->platform();
        $c = $this->number($this->office());
        $body = self::change($c, 'messages', ['messages' => [self::textMessage('5511987654321', 'Assunto reservado')]]);
        $this->webhook($body)->assertOk();
        $this->webhook($body)->assertOk();
        $event = WebhookEvent::admin()->where('externalId', 'like', $c->id.':%')->sole();
        $this->assertStringNotContainsString('reservado', (string) json_encode($event->payload));
        $this->processEvents($c);
        $this->assertSame('PROCESSED', $event->refresh()->status);
        $this->assertArrayNotHasKey('enc', (array) $event->payload);
        $this->assertSame(1, WhatsAppConversation::admin()->where('connectionId', $c->id)->value('unreadCount'));
    }

    public function test_numero_desconhecido_e_descartado(): void
    {
        $this->platform();
        $unknown = new WhatsAppConnection(['wabaId' => self::digits(), 'phoneNumberId' => self::digits()]);
        $before = WebhookEvent::admin()->where('provider', 'WHATSAPP')->count();
        $this->webhook(self::change($unknown, 'messages', ['messages' => [self::textMessage('5511987654321', 'Oi')]]))->assertOk();
        $this->assertSame($before, WebhookEvent::admin()->where('provider', 'WHATSAPP')->count());
    }

    public function test_bloco_grande_do_historico_e_aceito(): void
    {
        $this->platform();
        $c = $this->number($this->office());
        // Maior que o limite dos outros webhooks (256 KB).
        $this->webhook(self::change($c, 'history', ['history' => [['threads' => [], 'enchimento' => str_repeat('a', 2_900_000)]]]))->assertOk();
        $this->assertSame(1, WebhookEvent::admin()->where('externalId', 'like', $c->id.':%')->where('eventType', 'history')->count());
        WebhookEvent::admin()->where('externalId', 'like', $c->id.':%')->delete();
    }

    public function test_remocao_pelo_celular_pede_nova_conexao(): void
    {
        $this->platform();
        $c = $this->number($this->office());
        $this->deliver($c, 'account_update', ['event' => 'PARTNER_REMOVED', 'waba_info' => ['waba_id' => $c->wabaId]]);
        $this->assertNotSame('ACTIVE', $c->refresh()->status);
    }

    public function test_o_mesmo_aviso_da_conta_em_outra_hora_e_outro_acontecimento(): void
    {
        $this->platform();
        $c = $this->number($this->office());
        $removed = static fn (int $time) => ['object' => 'whatsapp_business_account', 'entry' => [['id' => $c->wabaId, 'time' => $time, 'changes' => [['field' => 'account_update', 'value' => ['event' => 'PARTNER_REMOVED', 'waba_info' => ['waba_id' => $c->wabaId]]]]]]];
        $this->webhook($removed(1798000000))->assertOk();
        $this->webhook($removed(1798000000))->assertOk();
        $this->processEvents($c);
        $this->assertSame(1, WebhookEvent::admin()->where('externalId', 'like', $c->id.':%')->count());
        $this->assertSame('RECONNECT_REQUIRED', $c->refresh()->status);

        // Conectado de novo e removido outra vez, semanas depois.
        $c->update(['status' => 'ACTIVE']);
        $this->webhook($removed(1799000000))->assertOk();
        $this->processEvents($c);
        $this->assertSame('RECONNECT_REQUIRED', $c->refresh()->status);
    }

    public function test_na_coexistencia_o_que_chegou_durante_a_queda_volta_como_nao_lido_sem_resposta_automatica(): void
    {
        $this->platform();
        $t = $this->office();
        $waba = self::digits();
        $phone = self::phone();
        $n = $this->number($t, ['phoneNumberId' => $phone['id'], 'wabaId' => $waba, 'aiMode' => 'AUTO', 'connectedAt' => Carbon::now()->subDays(30)]);
        $c = $this->conversation($n);
        $c->update(['unreadCount' => 0, 'status' => 'CLOSED']);
        $this->deliver($n, 'account_update', ['event' => 'PARTNER_REMOVED', 'waba_info' => ['waba_id' => $waba]]);
        $this->travel(40)->minutes();
        $this->meta($waba, $phone);
        $t['client']->post('/whatsapp/connections', self::CODE)->assertSuccessful()->assertJsonPath('status', 'ACTIVE');
        $this->deliver($n, 'history', ['history' => [['metadata' => ['phase' => 0, 'chunk_order' => 1, 'progress' => 100], 'threads' => [['id' => '5511987654321', 'messages' => [
            self::textMessage('5511987654321', 'Preciso falar com vocês', at: Carbon::now()->subMinutes(20)), self::textMessage('5511987654321', 'De antes da queda', at: Carbon::now()->subDays(3)),
        ]]]]]]);

        $window = $c->lastInboundAt;
        $c->refresh();
        $this->assertSame([1, 'OPEN'], [$c->unreadCount, $c->status]);
        // Só a mensagem recebida ao vivo abre a janela de 24 horas da Meta.
        $this->assertEquals($window, $c->lastInboundAt);
        $missed = WhatsAppMessage::admin()->where('conversationId', $c->id)->where('body', 'Preciso falar com vocês')->sole();
        $this->assertFalse($missed->isHistory);
        $this->assertTrue(WhatsAppMessage::admin()->where('conversationId', $c->id)->where('body', 'De antes da queda')->sole()->isHistory);
        $this->assertSame(1, Alert::admin()->where('tenantId', $n->tenantId)->where('link', '/app/crm/conversas')->count());
        $this->assertSame([], array_filter(app(JobsService::class)->records(), static fn (array $j) => ($j['name'] ?? '') === ReplyAssistant::JOB && ($j['data']['messageId'] ?? null) === $missed->id));
    }

    public function test_excluir_a_caixa_apaga_as_conversas_so_de_um_numero_desconectado(): void
    {
        $this->platform();
        $t = $this->office();
        $tenantId = $t['tenant']->id;
        $n = $this->number($t);
        $c = $this->conversation($n);
        $key = "tenants/$tenantId/whatsapp/{$c->id}/foto.jpg";
        self::lastMessage($c)->update(['mediaKey' => $key, 'mediaSize' => 1000, 'mediaStatus' => 'READY']);
        Tenant::admin()->where('id', $tenantId)->update(['storageUsedBytes' => 1500]);
        Alert::admin()->create(['tenantId' => $tenantId, 'userId' => $t['user']->id, 'category' => 'OTHER', 'title' => 'Nova mensagem de Ana', 'link' => '/app/crm/conversas/'.$c->id]);
        $other = $this->conversation($this->number($t), '5511912345678');

        $t['client']->del("/whatsapp/connections/{$n->id}/inbox")->assertStatus(409)->assertJsonPath('error.code', 'WHATSAPP_CONNECTED');
        $this->assertNotNull(WhatsAppConversation::admin()->find($c->id));
        $n->update(['status' => 'DISCONNECTED', 'tokenEnc' => null]);
        $this->addMember($tenantId, 'AUTONOMOUS_LAWYER')['client']->del("/whatsapp/connections/{$n->id}/inbox")->assertStatus(403);
        $this->office()['client']->del("/whatsapp/connections/{$n->id}/inbox")->assertStatus(404);

        $t['client']->del("/whatsapp/connections/{$n->id}/inbox")->assertOk()->assertJsonCount(1, 'items');
        $this->assertNull(WhatsAppConnection::admin()->find($n->id));
        $this->assertNull(WhatsAppConversation::admin()->find($c->id));
        $this->assertSame(0, WhatsAppMessage::admin()->where('conversationId', $c->id)->count());
        $this->assertSame(0, Alert::admin()->where('tenantId', $tenantId)->where('link', '/app/crm/conversas/'.$c->id)->count());
        $this->assertSame(500, (int) Tenant::admin()->where('id', $tenantId)->value('storageUsedBytes'));
        $queued = array_filter(app(JobsService::class)->records(), static fn (array $j) => ($j['name'] ?? '') === MediaService::JOB_REMOVE && in_array($key, $j['data']['keys'] ?? [], true));
        $this->assertCount(1, $queued);
        // O outro número não muda.
        $this->assertSame(1, WhatsAppMessage::admin()->where('conversationId', $other->id)->count());
    }

    public function test_arquivo_que_nao_sai_nao_impede_os_outros_e_volta_para_a_fila(): void
    {
        $storage = new class(app(SettingsService::class)) extends StorageService
        {
            /** @var list<string> */
            public array $removed = [];

            public function remove(string $key, ?array $at = null): void
            {
                if ($key === 'a') {
                    throw new \RuntimeException('Falha simulada no armazenamento');
                }
                $this->removed[] = $key;
            }
        };
        $this->app->instance(StorageService::class, $storage);
        try {
            $this->app->make(MediaService::class)->remove(['a', 'b']);
            $this->fail('A fila precisa saber da falha.');
        } catch (\RuntimeException) {
            $this->assertSame(['b'], $storage->removed);
        }
    }

    public function test_refazer_a_conexao_que_falha_nao_derruba_o_numero_que_funciona(): void
    {
        $this->platform();
        $t = $this->office();
        $waba = self::digits();
        $phone = self::phone();
        $n = $this->number($t, ['phoneNumberId' => $phone['id'], 'wabaId' => $waba]);
        Http::fake(['*/subscribed_apps*' => static fn (Request $r) => $r->method() === 'GET' ? Http::response(['data' => []]) : Http::response(['error' => ['code' => 100, 'message' => 'recusado']], 400)]);
        $this->meta($waba, $phone);
        $this->assertGreaterThanOrEqual(400, $t['client']->post('/whatsapp/connections', self::CODE)->getStatusCode());
        $n->refresh();
        $this->assertSame(['ACTIVE', 'token-de-teste', null], [$n->status, Crypto::decrypt($n->tokenEnc), $n->disconnectedAt]);
    }

    public function test_numero_que_perdeu_o_registro_na_meta_e_ativado_de_novo_com_o_mesmo_pin(): void
    {
        $this->platform();
        $t = $this->office();
        $waba = self::digits();
        $phone = self::phone(false);
        $n = $this->number($t, ['phoneNumberId' => $phone['id'], 'wabaId' => $waba, 'mode' => 'CLOUD', 'status' => 'RECONNECT_REQUIRED', 'pinEnc' => Crypto::encrypt('123456')]);
        $this->meta($waba, $phone);
        $t['client']->post('/whatsapp/connections', self::CODE)->assertSuccessful()->assertJsonPath('status', 'ACTIVE')->assertJsonPath('needsPin', false);
        Http::assertSent(static fn (Request $q) => str_contains($q->url(), "/{$phone['id']}/register") && $q['pin'] === '123456');
        $this->assertSame('123456', Crypto::decrypt($n->refresh()->pinEnc));
    }

    public function test_modelos_de_lembrete_vao_para_a_analise_da_meta_uma_vez(): void
    {
        $this->platform();
        $t = $this->office();
        $n = $this->number($t);
        $sent = [];
        Http::fake(['*/message_templates*' => static function (Request $r) use (&$sent) {
            if ($r->method() === 'GET') {
                return Http::response(['data' => array_map(static fn (array $x, int $i) => ['id' => (string) (100 + $i), 'status' => 'PENDING'] + $x, $sent, array_keys($sent))]);
            }
            // Um texto recusado não impede os outros.
            if ($r['name'] === 'lembrete_orvya_atividade') {
                return Http::response(['error' => ['code' => 100, 'message' => 'recusado']], 400);
            }
            $sent[] = $r->data();

            return Http::response(['id' => (string) (99 + count($sent)), 'status' => 'PENDING', 'category' => 'UTILITY']);
        }]);
        $submit = fn () => Ctx::runAsTenant($t['tenant']->id, fn () => app(ReminderTemplates::class)->submit($n->id));
        $submit();
        $this->assertCount(count(ReminderTemplates::all()) - 1, $sent);
        foreach ($sent as $x) {
            $body = $x['components'][0]['text'];
            // Regras da Meta: sem campo no começo nem no fim, e um exemplo para cada um.
            $this->assertDoesNotMatchRegularExpression('/^\{\{|\}\}\W*$/D', $body);
            $this->assertSame(TemplatesService::variables($body), array_column($x['components'][0]['example']['body_text_named_params'], 'param_name'));
            $this->assertSame(['UTILITY', 'pt_BR', 'named'], [$x['category'], $x['language'], $x['parameter_format']]);
        }
        $this->assertNotNull($n->refresh()->remindersAt);
        $this->assertSame(count($sent), WhatsAppTemplate::admin()->where('connectionId', $n->id)->where('status', 'PENDING')->count());

        // De novo, ou num número por QR Code, nada é enviado.
        $total = count($sent);
        $submit();
        $qr = $this->number($t, ['mode' => 'QR']);
        Ctx::runAsTenant($t['tenant']->id, fn () => app(ReminderTemplates::class)->submit($qr->id));
        $this->assertCount($total, $sent);
        $this->assertTrue($t['client']->get("/whatsapp/connections/{$n->id}/templates")->assertOk()->json('items.0.reminder'));
    }

    public function test_o_endereco_da_api_muda_so_pela_configuracao_e_vale_para_o_arquivo_recebido(): void
    {
        config(['whatsapp.graph_url' => 'http://meta-simulada:3000']);
        $file = 'http://meta-simulada:3000/arquivo/a.pdf';
        Http::fake([
            'http://meta-simulada:3000/v*' => static function () use (&$file) {
                return Http::response(['url' => $file, 'mime_type' => 'application/pdf']);
            },
            'http://meta-simulada:3000/arquivo/*' => Http::response('conteudo'),
        ]);
        $meta = (new MetaClient(self::APP_ID, 'segredo'))->withToken('token');
        $this->assertSame('conteudo', $meta->download('1')['bytes']);
        $file = 'http://meta-simulada:3000.exemplo.com/a.pdf';
        $this->expectException(MetaException::class);
        $meta->download('1');
    }
}
