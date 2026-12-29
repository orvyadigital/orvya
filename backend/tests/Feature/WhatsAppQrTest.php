<?php

namespace Tests\Feature;

use App\Core\Context\Ctx;
use App\Core\Context\RequestCtx;
use App\Core\Jobs\JobHandle;
use App\Core\Services\SettingsService;
use App\Core\Support\Crypto;
use App\Models\Alert;
use App\Models\WebhookEvent;
use App\Models\WhatsAppConnection;
use App\Models\WhatsAppConversation;
use App\Models\WhatsAppMessage;
use App\Models\WhatsAppQrSession;
use App\Modules\WhatsApp\Qr\QrConnection;
use App\Modules\WhatsApp\Qr\QrHistory;
use App\Modules\WhatsApp\Qr\QrPlatform;
use App\Modules\WhatsApp\Qr\QrSender;
use App\Modules\WhatsApp\WebhookService;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Http;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/** WhatsApp por QR Code: liberação, aceite, pareamento, eventos assinados, freios contra banimento, fila de envio e histórico. */
class WhatsAppQrTest extends TestCase
{
    use WhatsAppFixtures {
        tearDown as private tearDownFixtures;
    }

    /** Um número por teste: em toda a instalação, cada número só fica ligado a um escritório. */
    private string $phone = '';

    private const CLIENT = '5511987654321';

    /** Respostas do serviço por "MÉTODO caminho" (expressão regular); a primeira que casa vale. @var array<string, mixed> */
    private array $waha = [];

    /** @var list<array{0: string, 1: array<string, mixed>}> */
    private array $calls = [];

    protected function setUp(): void
    {
        parent::setUp();
        config(['orvya.waha.key' => 'chave-de-teste', 'orvya.waha.url' => 'http://waha:3000']);
        $this->phone = '55119'.random_int(6, 9).str_pad((string) random_int(0, 9_999_999), 7, '0', STR_PAD_LEFT);
        $this->release('ALL');
        Http::preventStrayRequests();
        Http::fake(['waha:3000/*' => function (Request $r) {
            $call = $r->method().' '.parse_url($r->url(), PHP_URL_PATH);
            $this->calls[] = [$call, (array) $r->data()];
            foreach ($this->waha + ['GET /api/sessions/[^/]+$' => Http::response(['message' => 'Session not found'], 404), 'GET .*/new-message-id$' => ['id' => 'NOVO'.count($this->calls)]] as $pattern => $answer) {
                if (preg_match('#^'.$pattern.'#', $call)) {
                    return is_array($answer) ? Http::response($answer) : $answer;
                }
            }

            return Http::response([]);
        }]);
    }

    protected function tearDown(): void
    {
        app(SettingsService::class)->remove(QrPlatform::KEY);
        app(SettingsService::class)->remove(QrPlatform::KEY.'.lastTest');
        $this->tearDownFixtures();
    }

    /** @param list<string> $tenantIds */
    private function release(string $release, array $tenantIds = []): void
    {
        app(SettingsService::class)->set(QrPlatform::KEY, ['release' => $release, 'tenantIds' => $tenantIds], null);
    }

    private function called(string $pattern): int
    {
        return count(array_filter($this->calls, static fn ($c) => preg_match('#^'.$pattern.'#', $c[0]) === 1));
    }

    /** @param array<string, mixed> $body */
    private function hook(WhatsAppQrSession $s, array $body, ?string $signature = null): TestResponse
    {
        $raw = (string) json_encode($body, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);

        return $this->call('POST', '/api/v1/webhooks/whatsapp-qr', [], [], [], [
            'CONTENT_TYPE' => 'application/json', 'HTTP_ACCEPT' => 'application/json', 'HTTP_X_WEBHOOK_HMAC' => $signature ?? hash_hmac('sha512', $raw, Crypto::decrypt($s->secretEnc)),
        ], $raw);
    }

    /** @param array<string, mixed> $payload @param array<string, mixed> $extra */
    private function receive(WhatsAppQrSession $s, string $event, array $payload, array $extra = []): void
    {
        $this->hook($s, $extra + ['id' => 'evt_'.self::uid(8), 'timestamp' => Carbon::now()->getTimestampMs(), 'event' => $event, 'session' => $s->name, 'payload' => $payload])->assertOk();
        foreach (WebhookEvent::admin()->where('provider', WebhookService::PROVIDER)->where('externalId', 'like', $s->id.':%')->where('status', 'RECEIVED')->orderBy('receivedAt')->pluck('id') as $id) {
            app(WebhookService::class)->process($id, new JobHandle('t', WebhookService::JOB, ['id' => $id], 0, WebhookService::ATTEMPTS));
        }
        Ctx::enter(new RequestCtx('test'));
    }

    private function pairing(array $t, array $body = []): WhatsAppQrSession
    {
        $id = $t['client']->post('/whatsapp/qr', $body + ['accepted' => true])->assertOk()->json('id');

        return WhatsAppQrSession::admin()->where('id', $id)->firstOrFail();
    }

    private function working(WhatsAppQrSession $s, ?string $phone = null): void
    {
        $this->receive($s, 'session.status', ['status' => 'WORKING'], ['me' => ['id' => ($phone ?? $this->phone).'@c.us', 'pushName' => 'Escritório']]);
    }

    /** Número conectado, há mais dias que os dos limites baixos. @return array{0: WhatsAppConnection, 1: WhatsAppQrSession} */
    private function paired(array $t, int $days = 30, array $body = []): array
    {
        $s = $this->pairing($t, $body);
        $this->working($s);
        $c = WhatsAppConnection::admin()->where('tenantId', $t['tenant']->id)->where('mode', 'QR')->firstOrFail();
        WhatsAppConnection::admin()->where('id', $c->id)->update(['connectedAt' => Carbon::now()->subDays($days)]);

        return [$c->refresh(), $s->refresh()];
    }

    /** @param array<string, mixed> $extra @return array<string, mixed> */
    private static function text(string $body, string $from = self::CLIENT, array $extra = []): array
    {
        return $extra + ['id' => "false_{$from}@c.us_".strtoupper(self::uid(10)), 'timestamp' => Carbon::now()->getTimestamp(), 'from' => $from.'@c.us', 'fromMe' => false, 'body' => $body, 'hasMedia' => false,
            '_data' => ['Info' => ['PushName' => 'Ana do WhatsApp'], 'Message' => ['conversation' => $body]]];
    }

    private function chat(WhatsAppConnection $c, WhatsAppQrSession $s, string $from = self::CLIENT): WhatsAppConversation
    {
        $this->receive($s, 'message.any', self::text('Bom dia', $from));

        return WhatsAppConversation::admin()->where('connectionId', $c->id)->where('waId', $from)->firstOrFail();
    }

    private function write(array $t, WhatsAppConversation $c, string $body, ?string $clientId = null): TestResponse
    {
        return $t['client']->post("/whatsapp/conversations/{$c->id}/messages", ['clientId' => $clientId ?? 'tela-'.self::uid(10), 'body' => $body]);
    }

    /** Anda a fila do número, uma etapa por vez. */
    private function step(WhatsAppConnection $c, int $times = 1): void
    {
        for ($i = 0; $i < $times; $i++) {
            Ctx::runAsTenant($c->tenantId, static fn () => app(QrSender::class)->run($c->id));
            $this->travel(10)->seconds();
        }
    }

    public function test_so_aparece_para_o_escritorio_liberado_e_sem_abrir_a_conexao_oficial(): void
    {
        $t = $this->office();
        $this->release('OFF');
        $t['client']->post('/whatsapp/qr', ['accepted' => true])->assertForbidden();
        $this->release('SELECTED', [$t['tenant']->id]);
        $t['client']->get('/whatsapp/connections')->assertOk()->assertJsonPath('qr', true)->assertJsonPath('signup', null);
        config(['orvya.waha.key' => '']);
        $t['client']->get('/whatsapp/connections')->assertForbidden();
    }

    public function test_sem_o_aceite_dos_riscos_nao_comeca(): void
    {
        $t = $this->office();
        $t['client']->post('/whatsapp/qr', ['accepted' => false])->assertStatus(422);
        $this->assertSame(0, WhatsAppQrSession::admin()->where('tenantId', $t['tenant']->id)->count());
        $s = $this->pairing($t);
        $this->assertSame($t['user']->id, $s->acceptedById);
        $create = array_values(array_filter($this->calls, static fn ($c) => $c[0] === 'POST /api/sessions'))[0][1];
        $this->assertSame(['status' => true, 'channels' => true, 'broadcast' => true, 'groups' => true], $create['config']['ignore']);
        $this->assertStringNotContainsString(Crypto::decrypt($s->secretEnc), (string) json_encode($s->getAttributes()));
    }

    public function test_evento_so_vale_com_a_assinatura_da_propria_sessao(): void
    {
        $s = $this->pairing($this->office());
        $body = ['event' => 'session.status', 'session' => $s->name, 'timestamp' => Carbon::now()->getTimestampMs(), 'payload' => ['status' => 'WORKING'], 'me' => ['id' => $this->phone.'@c.us']];
        $this->hook($s, $body, str_repeat('0', 128))->assertUnauthorized();
        $this->hook($s, ['session' => 'orvya-inexistente'] + $body)->assertUnauthorized();
        $this->assertSame(0, WebhookEvent::admin()->where('externalId', 'like', $s->id.':%')->count());
    }

    public function test_ler_o_codigo_cria_o_numero_com_a_ia_so_sugerindo(): void
    {
        $t = $this->office();
        [$c, $s] = $this->paired($t);
        $this->assertSame(['QR', 'ACTIVE', $c->id], [$c->mode, $c->status, $s->connectionId]);
        $t['client']->get("/whatsapp/qr/{$s->id}")->assertOk()->assertJsonPath('state', 'CONNECTED')->assertJsonPath('connection.id', $c->id);
        $t['client']->patch("/whatsapp/connections/{$c->id}", ['aiMode' => 'AUTO'])->assertStatus(422);
        $this->assertNotSame('AUTO', $c->refresh()->aiMode);
    }

    public function test_numero_da_conexao_oficial_nao_entra_por_qr_code(): void
    {
        $t = $this->office();
        $this->number($t, ['displayPhone' => preg_replace('/^55(\d\d)(\d{5})/', '+55 $1 $2-', $this->phone)]);
        $s = $this->pairing($t);
        $this->working($s);
        $t['client']->get("/whatsapp/qr/{$s->id}")->assertOk()->assertJsonPath('state', 'FAILED')->assertJsonPath('canRetry', false);
        $this->assertSame(0, WhatsAppConnection::admin()->where('tenantId', $t['tenant']->id)->where('mode', 'QR')->count());
        $this->assertSame(1, $this->called('DELETE /api/sessions/'));
    }

    public function test_banimento_para_a_sessao_e_recusa_nova_tentativa_antes_do_prazo(): void
    {
        $t = $this->office();
        [$c, $s] = $this->paired($t);
        $this->travel(1)->minutes();
        $this->receive($s, 'session.status', ['status' => 'FAILED', 'data' => ['reason' => ['event' => 'TemporaryBan', 'Code' => 101, 'Expire' => 7200 * 1_000_000_000]]]);
        $c->refresh();
        $this->assertSame(['RECONNECT_REQUIRED', 'TEMPORARY_BAN'], [$c->status, $c->restriction]);
        $this->assertEqualsWithDelta(7200, Carbon::now()->diffInSeconds($c->restrictedUntil), 5);
        $this->assertSame(1, $this->called('POST /api/sessions/[^/]+/stop'));
        $t['client']->post('/whatsapp/qr', ['accepted' => true, 'connectionId' => $c->id])->assertStatus(422)->assertJsonPath('error.code', 'WHATSAPP_QR_BANNED');
    }

    public function test_conectar_de_novo_para_a_sessao_que_falhou_e_leva_a_escolha_dos_grupos(): void
    {
        $t = $this->office();
        [$c, $s] = $this->paired($t);
        $this->travel(1)->minutes();
        $this->receive($s, 'session.status', ['status' => 'FAILED', 'data' => ['reason' => ['event' => 'LoggedOut', 'Reason' => 401]]]);
        $this->assertSame('RECONNECT_REQUIRED', $c->refresh()->status);
        $this->waha = ['GET /api/sessions/[^/]+$' => ['name' => $s->name, 'status' => 'FAILED', 'config' => ['ignore' => ['groups' => true]]]];
        $this->calls = [];
        $this->pairing($t, ['connectionId' => $c->id, 'groups' => true]);
        $path = '/api/sessions/'.$s->name;
        $this->assertSame(["GET $path", "POST $path/stop", "PUT $path", "POST $path/start"], array_slice(array_column($this->calls, 0), 0, 4));
        $this->assertFalse($this->calls[2][1]['config']['ignore']['groups']);
    }

    public function test_eco_do_arquivo_enviado_da_lugar_a_mensagem_da_tela(): void
    {
        $t = $this->office();
        [$c, $s] = $this->paired($t);
        $row = $this->chat($c, $s);
        $this->waha = ['POST /api/sendText$' => ['id' => 'true_'.self::CLIENT.'@c.us_ECO']];
        $id = $this->write($t, $row, 'Olá')->assertSuccessful()->json('id');
        $this->receive($s, 'message.any', self::text('Olá', extra: ['fromMe' => true, 'source' => 'app', 'id' => 'true_'.self::CLIENT.'@c.us_ECO']));
        $this->step($c, 2);
        $this->assertSame([$id], WhatsAppMessage::admin()->where('wamid', $c->id.':ECO')->pluck('id')->all());
    }

    public function test_queda_de_rede_nao_derruba_o_numero_nem_mexe_na_sessao(): void
    {
        [$c, $s] = $this->paired($this->office());
        $before = count($this->calls);
        $this->travel(1)->minutes();
        $this->receive($s, 'session.status', ['status' => 'STARTING']);
        $this->receive($s, 'session.status', ['status' => 'FAILED', 'data' => ['reason' => ['event' => 'ConnectFailure', 'Reason' => 503]]]);
        $this->assertSame('ACTIVE', $c->refresh()->status);
        $this->assertCount($before, $this->calls);
    }

    public function test_mensagem_recebida_conta_uma_vez_e_o_que_sai_do_celular_nao_avisa(): void
    {
        $t = $this->office();
        [$c, $s] = $this->paired($t);
        $m = self::text('Bom dia');
        $this->receive($s, 'message.any', $m);
        $this->receive($s, 'message.any', $m);
        $unread = static fn () => WhatsAppConversation::admin()->where('connectionId', $c->id)->value('unreadCount');
        $this->assertSame(1, $unread());
        $this->receive($s, 'message.any', self::text('Já respondo', extra: ['fromMe' => true, 'source' => 'app', 'id' => 'true_'.self::CLIENT.'@c.us_CELULAR']));
        $row = WhatsAppConversation::admin()->where('connectionId', $c->id)->firstOrFail();
        $this->assertSame(['Ana do WhatsApp', 0, self::CLIENT.'@c.us'], [$row->profileName, $row->unreadCount, $row->chatId]);
        $this->assertSame(['CUSTOMER', 'PHONE'], WhatsAppMessage::admin()->where('conversationId', $row->id)->orderBy('seq')->pluck('origin')->all());
    }

    public function test_grupo_so_entra_quando_ligado_e_mostra_quem_escreveu(): void
    {
        $t = $this->office();
        [$c, $s] = $this->paired($t);
        $this->waha = ['GET /api/[^/]+/groups/' => ['Name' => 'Família Silva']];
        $group = fn () => self::text('Oi, pessoal', extra: ['from' => '120363000000000001@g.us', 'id' => 'false_120363000000000001@g.us_'.strtoupper(self::uid(10)).'_'.self::CLIENT.'@c.us', 'participant' => self::CLIENT.'@c.us']);
        $this->receive($s, 'message.any', $group());
        $this->assertSame(0, WhatsAppConversation::admin()->where('connectionId', $c->id)->count());
        $t['client']->patch("/whatsapp/connections/{$c->id}", ['groupsEnabled' => true])->assertOk()->assertJsonPath('groupsEnabled', true);
        $this->receive($s, 'message.any', $group());
        $id = $t['client']->get('/whatsapp/conversations')->assertOk()->assertJsonPath('items.0.name', 'Família Silva')->assertJsonPath('items.0.isGroup', true)->json('items.0.id');
        $t['client']->get("/whatsapp/conversations/{$id}/messages")->assertOk()->assertJsonPath('items.0.author', 'Ana do WhatsApp');
    }

    public function test_envio_digita_antes_sai_uma_vez_e_espera_entre_mensagens(): void
    {
        $t = $this->office();
        [$c, $s] = $this->paired($t);
        $row = $this->chat($c, $s);
        $this->waha = ['POST /api/sendText$' => ['id' => 'true_'.self::CLIENT.'@c.us_ENVIADA']];
        $id = $this->write($t, $row, 'Olá', 'tela-unica1')->assertSuccessful()->assertJsonPath('status', 'SENDING')->json('id');
        $this->write($t, $row, 'Olá', 'tela-unica1')->assertSuccessful()->assertJsonPath('id', $id);
        $this->assertSame(0, $this->called('POST /api/sendText'));
        $this->step($c);
        $this->assertSame([1, 0], [$this->called('POST /api/startTyping'), $this->called('POST /api/sendText')]);
        $this->step($c, 3);
        $this->assertSame(1, $this->called('POST /api/sendText'));
        $m = WhatsAppMessage::admin()->where('id', $id)->firstOrFail();
        $this->assertSame(['SENT', $c->id.':ENVIADA'], [$m->status, $m->wamid]);
        $this->receive($s, 'message.ack', ['id' => 'true_'.self::CLIENT.'@c.us_ENVIADA', 'fromMe' => true, 'ack' => 3]);
        $this->assertSame('READ', $m->refresh()->status);
    }

    public function test_recusa_por_restricao_nao_repete_e_segura_quem_nao_escreveu_ha_pouco(): void
    {
        $t = $this->office();
        [$c, $s] = $this->paired($t);
        $row = $this->chat($c, $s);
        $old = $this->chat($c, $s, '5511912345678');
        WhatsAppConversation::admin()->where('id', $old->id)->update(['lastInboundAt' => Carbon::now()->subDays(2)]);
        $this->waha = ['POST /api/sendText$' => Http::response(['exception' => ['message' => 'server returned error 463']], 500), 'GET /api/sessions/[^/]+/timelock' => ['isActive' => true, 'timeEnforcementEnds' => Carbon::now()->addHours(6)->getTimestamp()]];
        $id = $this->write($t, $row, 'Olá')->assertSuccessful()->json('id');
        $this->step($c, 5);
        $this->assertSame(1, $this->called('POST /api/sendText'));
        $this->assertSame('FAILED', WhatsAppMessage::admin()->where('id', $id)->value('status'));
        $c->refresh();
        $this->assertSame(['ACTIVE', 'NEW_CHATS'], [$c->status, $c->restriction]);
        $this->assertSame(0, $this->called('POST /api/sessions/[^/]+/(stop|start|restart|logout)'));
        $this->assertTrue(Alert::admin()->where('tenantId', $t['tenant']->id)->where('title', 'like', 'O WhatsApp restringiu%')->exists());
        $this->write($t, $old, 'Olá')->assertStatus(422)->assertJsonPath('error.code', 'WHATSAPP_QR_LIMIT');
        $this->write($t, $row, 'Olá de novo')->assertSuccessful();
    }

    public function test_sem_resposta_do_servico_fica_sem_confirmacao_e_nao_repete(): void
    {
        $t = $this->office();
        [$c, $s] = $this->paired($t);
        $row = $this->chat($c, $s);
        $this->waha = ['POST /api/sendText$' => Http::response(['error' => 'timeout'], 504)];
        $id = $this->write($t, $row, 'Olá')->assertSuccessful()->json('id');
        $this->step($c, 5);
        $this->assertSame(1, $this->called('POST /api/sendText'));
        $this->assertSame('UNCONFIRMED', WhatsAppMessage::admin()->where('id', $id)->value('status'));
    }

    public function test_escreve_primeiro_no_endereco_que_o_whatsapp_informa(): void
    {
        $t = $this->office();
        [$c, $s] = $this->paired($t);
        // O WhatsApp conhece este celular sem o nono dígito.
        $this->waha = ['GET /api/contacts/check-exists$' => ['numberExists' => true, 'chatId' => '551187654321@c.us', 'pn' => '551187654321@c.us'], 'POST /api/sendText$' => ['id' => 'true_551187654321@c.us_PRIMEIRA']];
        $start = fn () => $t['client']->post('/whatsapp/conversations', ['connectionId' => $c->id, 'phone' => '(11) 98765-4321']);
        $id = $start()->assertSuccessful()->json('id');
        $row = WhatsAppConversation::admin()->where('id', $id)->firstOrFail();
        $this->assertSame(['551187654321@c.us', '551187654321', null], [$row->chatId, $row->waId, $row->lastInboundAt]);
        $this->write($t, $row, 'Olá, aqui é do escritório')->assertSuccessful();
        $this->step($c, 3);
        $this->assertSame(1, $this->called('POST /api/sendText'));
        // Abrir de novo não consulta outra vez, e a resposta cai na mesma conversa.
        $start()->assertSuccessful()->assertJsonPath('id', $id);
        $this->assertSame(1, $this->called('GET /api/contacts/check-exists'));
        $this->receive($s, 'message.any', self::text('Boa tarde', '551187654321'));
        $this->assertSame(1, WhatsAppConversation::admin()->where('connectionId', $c->id)->count());
        // Os modelos são da conexão oficial.
        $t['client']->get("/whatsapp/connections/{$c->id}/templates")->assertOk()->assertJsonPath('items', []);
    }

    public function test_telefone_sem_whatsapp_nao_abre_conversa(): void
    {
        $t = $this->office();
        [$c] = $this->paired($t);
        $start = fn () => $t['client']->post('/whatsapp/conversations', ['connectionId' => $c->id, 'phone' => '(11) 98765-4321']);
        $this->waha = ['GET /api/contacts/check-exists$' => ['numberExists' => false, 'chatId' => null]];
        $start()->assertStatus(422)->assertJsonPath('error.code', 'VALIDATION_ERROR');
        $this->waha = ['GET /api/contacts/check-exists$' => Http::response(['message' => 'erro'], 500)];
        $start()->assertStatus(422)->assertJsonPath('error.code', 'WHATSAPP_QR_FAILED');
        $this->assertSame(0, WhatsAppConversation::admin()->where('connectionId', $c->id)->count());
    }

    public function test_responde_a_quem_so_recebeu_mensagem_do_celular(): void
    {
        $t = $this->office();
        [$c, $s] = $this->paired($t);
        $this->receive($s, 'message.any', self::text('Boa tarde', extra: ['fromMe' => true, 'source' => 'app', 'id' => 'true_'.self::CLIENT.'@c.us_PRIMEIRA']));
        $this->write($t, WhatsAppConversation::admin()->where('connectionId', $c->id)->firstOrFail(), 'Olá')->assertSuccessful();
    }

    public function test_nao_ha_limite_de_mensagens_por_hora_nem_por_dia(): void
    {
        $t = $this->office();
        // Na primeira semana, o limite era de 30 por hora e 150 por dia.
        [$c, $s] = $this->paired($t, 1);
        $row = $this->chat($c, $s);
        $data = ['tenantId' => $c->tenantId, 'conversationId' => $row->id, 'direction' => 'OUT', 'origin' => 'OFFICE', 'type' => 'text', 'body' => 'Olá', 'status' => 'SENT', 'sentAt' => Carbon::now()->subMinutes(30)];
        for ($i = 0; $i < 160; $i++) {
            WhatsAppMessage::admin()->create($data + ['clientId' => 'x-'.self::uid(12)]);
        }
        $row->update(['lastInboundAt' => Carbon::now()->subMinute(), 'lastMessageAt' => Carbon::now()]);
        $this->write($t, $row, 'Mais uma')->assertSuccessful();
        // Conversa parada há mais de 30 dias também volta sem cota.
        $row->update(['lastInboundAt' => Carbon::now()->subDays(40)]);
        WhatsAppMessage::admin()->where('conversationId', $row->id)->where('direction', 'OUT')->update(['sentAt' => Carbon::now()->subHours(2)]);
        $this->write($t, $row, 'De volta')->assertSuccessful();
    }

    public function test_mesmo_texto_para_muitas_conversas_e_recusado(): void
    {
        $t = $this->office();
        [$c, $s] = $this->paired($t);
        $body = str_repeat('Prezado cliente, temos novidades. ', 4);
        for ($i = 0; $i < 5; $i++) {
            $this->write($t, $this->chat($c, $s, '551191234560'.$i), $body)->assertSuccessful();
        }
        $this->write($t, $this->chat($c, $s, '5511912345609'), $body)->assertStatus(422)->assertJsonPath('error.code', 'WHATSAPP_QR_LIMIT');
    }

    public function test_bloqueio_e_do_orvya_e_guarda_a_mensagem_sem_avisar(): void
    {
        $t = $this->office();
        [$c, $s] = $this->paired($t);
        $row = $this->chat($c, $s);
        $t['client']->post("/whatsapp/conversations/{$row->id}/read")->assertSuccessful();
        $t['client']->post("/whatsapp/conversations/{$row->id}/block", ['blocked' => true])->assertSuccessful();
        $this->receive($s, 'message.any', self::text('Ainda aqui'));
        $this->assertSame([0, 2], [$row->refresh()->unreadCount, WhatsAppMessage::admin()->where('conversationId', $row->id)->count()]);
    }

    public function test_historico_do_celular_entra_sem_contar_como_nao_lido(): void
    {
        $t = $this->office();
        [$c, $s] = $this->paired($t);
        $at = Carbon::now()->subDays(40)->getTimestamp();
        $this->waha = [
            'GET /api/contacts/all$' => [['id' => self::CLIENT.'@c.us', 'name' => 'Ana da Agenda']],
            'GET /api/[^/]+/chats$' => [['id' => self::CLIENT.'@c.us', 'name' => 'Ana'], ['id' => 'status@broadcast', 'name' => 'Status']],
            'GET /api/[^/]+/chats/[^/]+/messages$' => [
                self::text('Preciso de ajuda', extra: ['timestamp' => $at]),
                self::text('Chega pelo evento', extra: ['timestamp' => Carbon::now()->addMinute()->getTimestamp()]),
                ['id' => 'false_'.self::CLIENT.'@c.us_FOTO', 'timestamp' => $at + 60, 'from' => self::CLIENT.'@c.us', 'fromMe' => false, 'hasMedia' => true, '_data' => ['Message' => ['imageMessage' => ['mimetype' => 'image/jpeg']]]],
            ],
        ];
        $import = static fn () => Ctx::runAsTenant($c->tenantId, static fn () => app(QrHistory::class)->import(['id' => $c->id, 'round' => 4, 'offset' => 0, 'since' => cache('whatsapp:qr:import:'.$c->id)], new JobHandle('t', QrHistory::JOB_IMPORT, [], 0, 5)));
        $import();
        $this->assertSame(['DONE', 'DONE', 100], [$c->refresh()->historySync, $c->contactsSync, $c->historyProgress]);
        $row = WhatsAppConversation::admin()->where('connectionId', $c->id)->firstOrFail();
        $this->assertSame(['Ana da Agenda', 0], [$row->profileName, $row->unreadCount]);
        $this->assertNotNull($row->lastInboundAt);
        $items = $t['client']->get("/whatsapp/conversations/{$row->id}/messages")->assertOk()->json('items');
        $this->assertCount(2, $items);
        $this->assertSame([null, true], [$items[0]['media'], $items[1]['media']['onDemand']]);
    }

    public function test_desconectar_tira_o_aparelho_do_celular_e_guarda_as_conversas(): void
    {
        $t = $this->office();
        [$c, $s] = $this->paired($t);
        $row = $this->chat($c, $s);
        $t['client']->del("/whatsapp/connections/{$c->id}")->assertSuccessful();
        $this->assertSame('DISCONNECTED', $c->refresh()->status);
        $this->assertSame([1, 1], [$this->called('POST /api/sessions/[^/]+/logout'), $this->called('DELETE /api/sessions/')]);
        $this->assertNull(WhatsAppQrSession::admin()->where('id', $s->id)->first());
        $this->assertNotNull(WhatsAppConversation::admin()->where('id', $row->id)->first());
    }

    public function test_conferencia_remove_so_a_sessao_do_orvya_sem_dono(): void
    {
        $this->waha = ['GET /api/sessions$' => [['name' => 'orvya-sem-dono'], ['name' => 'outra-coisa']]];
        app(QrConnection::class)->check();
        $this->assertSame([1, 0], [$this->called('DELETE /api/sessions/orvya-sem-dono'), $this->called('DELETE /api/sessions/outra-coisa')]);
    }

    public function test_um_escritorio_nao_ve_o_pareamento_do_outro(): void
    {
        $s = $this->pairing($this->office());
        $other = $this->office();
        $other['client']->get("/whatsapp/qr/{$s->id}")->assertNotFound();
        $other['client']->del("/whatsapp/qr/{$s->id}")->assertNotFound();
    }

    public function test_liberacao_no_super_admin_exige_o_servico_configurado(): void
    {
        $sa = $this->createSuperAdmin();
        $sa['client']->put('/superadmin/integrations/whatsapp/qr', ['release' => 'ALL'])->assertOk()->assertJsonPath('qr.release', 'ALL');
        $this->createSuperAdmin('SUPPORT')['client']->put('/superadmin/integrations/whatsapp/qr', ['release' => 'OFF'])->assertForbidden();
        config(['orvya.waha.key' => '']);
        $sa['client']->put('/superadmin/integrations/whatsapp/qr', ['release' => 'ALL'])->assertStatus(422);
    }
}
