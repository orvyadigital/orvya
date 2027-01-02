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
use App\Modules\WhatsApp\Qr\QrGroups;
use App\Modules\WhatsApp\Qr\QrHistory;
use App\Modules\WhatsApp\Qr\QrPlatform;
use App\Modules\WhatsApp\Qr\QrSender;
use App\Modules\WhatsApp\SendService;
use App\Modules\WhatsApp\WebhookService;
use Closure;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;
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
                    return is_array($answer) ? Http::response($answer) : ($answer instanceof Closure ? $answer($r) : $answer);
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
        $t['client']->get("/whatsapp/conversations/{$id}/messages")->assertOk()->assertJsonPath('items.0.author', '~Ana do WhatsApp');
    }

    private const GROUP = '120363000000000001@g.us';

    /** @param array<string, mixed> $extra @return array<string, mixed> o grupo como o serviço o descreve */
    private function family(array $extra = []): array
    {
        $person = static fn (string $lid, string $phone, bool $admin = false, bool $owner = false) => ['JID' => $lid.'@lid', 'PhoneNumber' => $phone.'@s.whatsapp.net', 'IsAdmin' => $admin, 'IsSuperAdmin' => $owner, 'Error' => 0];

        return $extra + [
            'JID' => self::GROUP, 'Name' => 'Família Silva', 'Topic' => 'Inventário', 'GroupCreated' => '2026-12-01T12:00:00Z', 'IsLocked' => false, 'IsAnnounce' => false, 'MemberAddMode' => 'admin_add',
            'Participants' => [$person('100000000001', $this->phone, true), $person('100000000002', self::CLIENT, true, true), $person('100000000003', '5511912345678')],
        ];
    }

    /** @param array<string, mixed> $family @return array{0: array<string, mixed>, 1: WhatsAppConnection, 2: WhatsAppQrSession, 3: string} */
    private function group(array $family = []): array
    {
        $t = $this->office();
        [$c, $s] = $this->paired($t, 30, ['groups' => true]);
        $this->waha = ['GET /api/[^/]+/groups/[^/]+$' => $this->family($family), 'GET /api/[^/]+/groups$' => [$this->family($family)]];
        Ctx::runAsTenant($c->tenantId, static fn () => app(QrGroups::class)->sync($c->id));

        return [$t, $c, $s, WhatsAppConversation::admin()->where('connectionId', $c->id)->where('bsuid', self::GROUP)->firstOrFail()->id];
    }

    /** @param array<string, mixed> $extra @return array<string, mixed> */
    private static function said(string $body, string $lid = '100000000002', array $extra = []): array
    {
        return self::text($body, extra: $extra + ['from' => self::GROUP, 'id' => 'false_'.self::GROUP.'_'.strtoupper(self::uid(10)).'_'.$lid.'@lid', 'participant' => $lid.'@lid']);
    }

    public function test_grupos_do_celular_entram_na_lista_com_dados_e_membros(): void
    {
        [$t, , , $id] = $this->group();
        $t['client']->get('/whatsapp/conversations?box=GROUPS')->assertOk()->assertJsonPath('items.0.id', $id)->assertJsonPath('items.0.group', ['size' => 3, 'left' => false, 'admin' => true, 'canSend' => true]);
        $g = $t['client']->get("/whatsapp/conversations/{$id}/group")->assertOk()->assertJsonPath('subject', 'Família Silva')->assertJsonPath('description', 'Inventário')
            ->assertJsonPath('can', ['edit' => true, 'send' => true, 'add' => true, 'manage' => true]);
        $this->assertSame('Você', $g->json('participants.0.name'));
        $this->assertSame(['ADMIN', 'OWNER', 'MEMBER'], array_column($g->json('participants'), 'role'));
    }

    public function test_avisos_do_grupo_so_vao_para_quem_pede_e_nao_contam_como_nao_lidos(): void
    {
        [$t, , $s, $id] = $this->group();
        $event = ['type' => 'leave', 'group' => ['id' => self::GROUP], 'participants' => [['id' => '100000000003@lid', 'pn' => '5511912345678@c.us', 'role' => 'participant']],
            '_data' => ['JID' => self::GROUP, 'Sender' => '100000000002@lid', 'SenderPN' => self::CLIENT.'@s.whatsapp.net', 'Timestamp' => '2026-12-30T12:00:00Z']];
        $this->receive($s, 'group.v2.participants', $event);
        $this->receive($s, 'group.v2.participants', $event);
        $this->assertSame([], $t['client']->get("/whatsapp/conversations/{$id}/messages")->assertOk()->json('items'));
        $items = $t['client']->get("/whatsapp/conversations/{$id}/messages?notices=1")->assertOk()->json('items');
        $this->assertCount(1, $items);
        $this->assertStringContainsString('removeu', $items[0]['notice']);
        $t['client']->get("/whatsapp/conversations/{$id}")->assertOk()->assertJsonPath('group.size', 2)->assertJsonPath('unread', 0);
    }

    public function test_mencao_chega_com_o_nome_e_sai_com_o_endereco(): void
    {
        [$t, , $s, $id] = $this->group();
        $this->receive($s, 'message.any', self::said('Oi @100000000001', extra: ['_data' => ['Info' => ['PushName' => 'Ana do WhatsApp'], 'Message' => ['extendedTextMessage' => ['text' => 'Oi @100000000001', 'contextInfo' => ['mentionedJID' => ['100000000001@lid']]]]]]));
        $m = $t['client']->get("/whatsapp/conversations/{$id}/messages")->assertOk()->assertJsonPath('items.0.body', 'Oi @Você')->assertJsonPath('items.0.mentions', ['@Você'])->assertJsonPath('items.0.mentionsMe', true);
        $this->assertSame('~Ana do WhatsApp', $m->json('items.0.author'));
        $t['client']->post("/whatsapp/conversations/{$id}/messages", ['clientId' => self::uid(20), 'body' => '@~Ana do WhatsApp, recebido', 'mentions' => [['id' => '100000000002@lid', 'name' => '~Ana do WhatsApp']]])
            ->assertOk()->assertJsonPath('body', '@~Ana do WhatsApp, recebido');
        $sent = WhatsAppMessage::admin()->where('conversationId', $id)->where('direction', 'OUT')->firstOrFail();
        $this->assertSame('@100000000002, recebido', $sent->body);
        $this->assertSame(['100000000002@lid'], $sent->payload['mentions']);
    }

    public function test_email_e_nome_parecido_nao_marcam_ninguem_no_grupo(): void
    {
        [$t, , $s, $id] = $this->group();
        $this->receive($s, 'message.any', self::said('Oi'));
        $body = 'contato@todosjuntos.com.br, x@allianz.com.br, @~Ana do WhatsAppinho e *@todos*';
        $t['client']->post("/whatsapp/conversations/{$id}/messages", ['clientId' => self::uid(20), 'body' => $body, 'mentions' => [['id' => '100000000002@lid', 'name' => '~Ana do WhatsApp'], ['id' => 'all', 'name' => 'todos']]])
            ->assertOk()->assertJsonPath('body', $body)->assertJsonPath('mentions', ['@todos']);
        $sent = WhatsAppMessage::admin()->where('conversationId', $id)->where('direction', 'OUT')->firstOrFail();
        $this->assertSame('contato@todosjuntos.com.br, x@allianz.com.br, @~Ana do WhatsAppinho e *@all*', $sent->body);
        $this->assertSame(['mentionAll' => true], $sent->payload);
    }

    public function test_mensagem_do_grupo_so_fica_lida_quando_todos_leem(): void
    {
        [$t, $c, $s, $id] = $this->group();
        $m = WhatsAppMessage::admin()->create(['tenantId' => $c->tenantId, 'conversationId' => $id, 'wamid' => $c->id.':ABC123', 'direction' => 'OUT', 'origin' => 'OFFICE', 'type' => 'text', 'body' => 'Bom dia', 'status' => 'SENT', 'sentAt' => Carbon::now()]);
        $ack = fn (string $who, int $level) => $this->receive($s, 'message.ack.group', ['id' => 'true_'.self::GROUP.'_ABC123_'.$who.'@lid', 'from' => self::GROUP, 'fromMe' => true, 'participant' => $who.'@lid', 'ack' => $level]);
        $ack('100000000002', 3);
        $this->assertSame('SENT', $m->refresh()->status);
        $ack('100000000003', 2);
        $this->assertSame('DELIVERED', $m->refresh()->status);
        $info = $t['client']->get("/whatsapp/messages/{$m->id}/receipts")->assertOk()->assertJsonPath('pending', 0);
        $this->assertSame([1, 1], [count($info->json('read')), count($info->json('delivered'))]);
        $ack('100000000003', 3);
        $this->assertSame('READ', $m->refresh()->status);
    }

    public function test_cada_pessoa_do_grupo_tem_a_sua_reacao(): void
    {
        [$t, $c, $s, $id] = $this->group();
        $this->receive($s, 'message.any', self::said('Combinado'));
        $wamid = (string) WhatsAppMessage::admin()->where('conversationId', $id)->value('wamid');
        $react = fn (string $who, string $emoji) => $this->receive($s, 'message.reaction', ['from' => self::GROUP, 'fromMe' => false, 'participant' => $who.'@lid', 'reaction' => ['messageId' => 'false_'.self::GROUP.'_'.substr($wamid, strlen($c->id) + 1).'_100000000002@lid', 'text' => $emoji]]);
        $react('100000000002', '👍');
        $react('100000000003', '🙏');
        $react('100000000002', '');
        $m = $t['client']->get("/whatsapp/conversations/{$id}/messages")->assertOk()->assertJsonPath('items.0.reactions', ['in' => '🙏']);
        $this->assertSame(['🙏'], array_column($m->json('items.0.reactors'), 'emoji'));
    }

    public function test_grupo_so_de_administradores_e_grupo_deixado_nao_recebem_mensagem(): void
    {
        $members = $this->family()['Participants'];
        $members[0]['IsAdmin'] = false;
        [$t, $c, , $id] = $this->group(['IsAnnounce' => true, 'IsLocked' => true, 'Participants' => $members]);
        $send = fn () => $t['client']->post("/whatsapp/conversations/{$id}/messages", ['clientId' => self::uid(20), 'body' => 'Oi']);
        $this->assertSame('WHATSAPP_GROUP_ADMINS_ONLY', $send()->assertStatus(422)->json('error.code'));
        $t['client']->patch("/whatsapp/conversations/{$id}/group", ['subject' => 'Outro nome'])->assertStatus(422)->assertJsonPath('error.code', 'WHATSAPP_GROUP_NOT_ADMIN');
        $this->waha = ['GET /api/[^/]+/groups/[^/]+$' => $this->family(['Participants' => array_slice($members, 1)])];
        Ctx::runAsTenant($c->tenantId, fn () => app(QrGroups::class)->store($c, $this->family(['Participants' => array_slice($members, 1)])));
        $this->assertSame('WHATSAPP_GROUP_LEFT', $send()->assertStatus(422)->json('error.code'));
    }

    /** @return array{connectionId: string, subject: string, phones: list<string>} */
    private static function newGroup(WhatsAppConnection $c, string $subject = 'Família Silva'): array
    {
        return ['connectionId' => $c->id, 'subject' => $subject, 'phones' => ['(11) 98765-4321']];
    }

    public function test_criar_grupo_repetido_devolve_o_que_ja_foi_criado(): void
    {
        $t = $this->office();
        [$c] = $this->paired($t, 30, ['groups' => true]);
        $key = ['Idempotency-Key' => (string) Str::uuid()];
        $during = null;
        $this->waha = ['GET /api/contacts/check-exists' => ['numberExists' => true, 'chatId' => self::CLIENT.'@c.us'], 'POST /api/[^/]+/groups$' => function () use ($t, $c, $key, &$during) {
            // A repetição chega enquanto o WhatsApp ainda cria o grupo.
            if ($this->called('POST /api/[^/]+/groups$') === 1) {
                $during = $t['client']->post('/whatsapp/groups', self::newGroup($c), $key);
            }

            return Http::response($this->family());
        }];
        $id = $t['client']->post('/whatsapp/groups', self::newGroup($c), $key)->assertOk()->json('id');
        $this->assertSame([409, 'WHATSAPP_GROUP_IN_PROGRESS'], [$during?->status(), $during?->json('error.code')]);
        $t['client']->post('/whatsapp/groups', self::newGroup($c), $key)->assertOk()->assertJsonPath('id', $id);
        $this->assertSame(1, $this->called('POST /api/[^/]+/groups$'));

        // A mesma chave com outros dados é recusada; outro pedido, ou um aplicativo antigo sem a chave, cria o seu.
        $t['client']->post('/whatsapp/groups', self::newGroup($c, 'Obra'), $key)->assertStatus(409)->assertJsonPath('error.code', 'REQUEST_INTENT_CONFLICT');
        $t['client']->post('/whatsapp/groups', self::newGroup($c), ['Idempotency-Key' => (string) Str::uuid()])->assertOk();
        $t['client']->post('/whatsapp/groups', self::newGroup($c))->assertOk();
        $this->assertSame(3, $this->called('POST /api/[^/]+/groups$'));
    }

    public function test_grupo_sem_resposta_do_whatsapp_pede_para_conferir_antes_de_criar_outro(): void
    {
        $t = $this->office();
        [$c] = $this->paired($t, 30, ['groups' => true]);
        $refusal = function (mixed $answer) use ($t, $c): string {
            $this->waha = ['GET /api/contacts/check-exists' => ['numberExists' => true, 'chatId' => self::CLIENT.'@c.us'], 'POST /api/[^/]+/groups$' => $answer];

            return $t['client']->post('/whatsapp/groups', self::newGroup($c))->assertStatus(422)->assertJsonPath('error.code', 'WHATSAPP_QR_FAILED')->json('error.message');
        };
        $check = 'O WhatsApp não confirmou a criação do grupo. Confira no celular antes de criar outro.';
        $this->assertSame($check, $refusal(Http::response(['error' => 'timeout'], 504)));
        $this->assertSame($check, $refusal(Http::failedConnection('cURL error 28: Operation timed out after 40001 milliseconds with 0 bytes received')));
        // Conexão que nem abriu: nada foi criado, e tentar de novo não faz outro.
        $this->assertSame('O WhatsApp não aceitou a mudança agora. Tente de novo em instantes.', $refusal(Http::failedConnection('cURL error 7: Failed to connect to waha port 3000')));
    }

    public function test_adicionar_ao_grupo_conta_quem_nao_pode_entrar(): void
    {
        [$t, , , $id] = $this->group();
        $this->waha = ['GET /api/contacts/check-exists' => ['numberExists' => true, 'chatId' => '5511955554444@c.us'], 'POST /api/[^/]+/groups/[^/]+/participants/add$' => [['JID' => '5511955554444@s.whatsapp.net', 'Error' => 403]]] + $this->waha;
        $t['client']->post("/whatsapp/conversations/{$id}/group/people", ['phones' => ['(11) 95555-4444']])->assertOk()->assertJsonPath('failed.0.reason', 'só entra no grupo pelo link de convite')->assertJsonPath('group.size', 3);
    }

    public function test_pedidos_para_entrar_no_grupo_nao_consultam_o_whatsapp_a_cada_mensagem(): void
    {
        [$t, $c, , $id] = $this->group();
        $live = 'GET /api/[^/]+/groups/[^/]+/participants/join-requests$';
        $this->waha = [$live => [['requesterId' => '100000000009@lid', 'requesterPn' => '5511933334444@s.whatsapp.net', 'timestamp' => 1767225600]]] + $this->waha;
        $requests = static fn () => $t['client']->get("/whatsapp/conversations/{$id}/group/requests")->assertOk()->json('items');
        $this->assertSame([[], 0], [$requests(), $this->called($live)]);

        Ctx::runAsTenant($c->tenantId, fn () => app(QrGroups::class)->store($c, $this->family(['IsJoinApprovalRequired' => true])));
        $this->assertSame(['(11) 93333-4444'], array_column($requests(), 'name'));
        $requests();
        $this->assertSame(1, $this->called($live));

        // Respondido o pedido ou passado o prazo, a lista é lida de novo.
        $this->waha = [$live => []] + $this->waha;
        $t['client']->post("/whatsapp/conversations/{$id}/group/requests", ['id' => '100000000009@lid', 'approve' => false])->assertOk()->assertJsonPath('items', []);
        $this->assertSame(2, $this->called($live));
        $this->travel(5)->minutes();
        $requests();
        $this->assertSame(3, $this->called($live));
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

    public function test_falha_na_fila_traz_a_conversa_de_volta_e_avisa_quem_escreveu(): void
    {
        $t = $this->office();
        $this->addMember($t['tenant']->id, 'AUTONOMOUS_LAWYER');
        [$c, $s] = $this->paired($t);
        $row = $this->chat($c, $s);
        $alerts = static fn () => Alert::admin()->where('tenantId', $t['tenant']->id)->where('title', 'like', 'A mensagem para %')->orderBy('createdAt')->get();
        // Envia e, com a mensagem ainda na fila, fecha ou adia, como "Enviar e fechar" e "Enviar e adiar".
        $sendAnd = function (array $change, mixed $answer) use ($t, $c, $row): string {
            $this->waha = ['POST /api/sendText$' => $answer];
            $id = $this->write($t, $row, 'Até logo')->assertSuccessful()->assertJsonPath('status', 'SENDING')->json('id');
            $t['client']->patch("/whatsapp/conversations/{$row->id}", $change)->assertOk();
            $this->step($c, 3);

            return WhatsAppMessage::admin()->where('id', $id)->value('status');
        };

        $this->assertSame('FAILED', $sendAnd(['status' => 'CLOSED'], Http::response(['message' => 'recusado'], 400)));
        $this->assertSame('OPEN', $row->refresh()->status);
        $this->assertSame([[$t['user']->id, '/app/crm/conversas/'.$row->id]], $alerts()->map(static fn ($a) => [$a->userId, $a->link])->all());

        // Enquanto a pessoa não lê o aviso, outra falha na mesma conversa não cria mais um.
        $this->assertSame('FAILED', $sendAnd(['status' => 'CLOSED'], Http::response(['message' => 'recusado'], 400)));
        $this->assertSame('OPEN', $row->refresh()->status);
        $this->assertCount(1, $alerts());

        // Sem confirmação, a adiada também volta: é preciso conferir antes de mandar de novo.
        $this->assertSame('UNCONFIRMED', $sendAnd(['snoozedUntil' => Carbon::now()->addDay()->toIso8601String()], Http::response(['error' => 'timeout'], 504)));
        $this->assertNull($row->refresh()->snoozedUntil);
        $this->assertSame(['A mensagem para Ana do WhatsApp no WhatsApp não saiu', 'A mensagem para Ana do WhatsApp no WhatsApp ficou sem confirmação'], $alerts()->pluck('title')->all());

        $events = $t['client']->get("/whatsapp/conversations/{$row->id}/events")->assertOk()->json('items');
        $this->assertSame([['CLOSED', null], ['REOPENED', 'UNSENT'], ['CLOSED', null], ['REOPENED', 'UNSENT'], ['SNOOZED', null], ['WOKE', 'UNSENT']], array_map(static fn ($e) => [$e['type'], $e['reason']], $events));
        // Cada mensagem foi ao WhatsApp uma vez só.
        $this->assertSame(3, $this->called('POST /api/sendText'));
    }

    public function test_mensagem_esquecida_na_fila_traz_a_conversa_de_volta(): void
    {
        $t = $this->office();
        [$c, $s] = $this->paired($t);
        $row = $this->chat($c, $s);
        $id = $this->write($t, $row, 'Até logo')->assertSuccessful()->json('id');
        $t['client']->patch("/whatsapp/conversations/{$row->id}", ['status' => 'CLOSED'])->assertOk();
        WhatsAppMessage::admin()->where('id', $id)->update(['createdAt' => Carbon::now()->subMinutes(QrSender::MAX_WAIT_MINUTES + 1)]);
        app(SendService::class)->expireStuck();
        $this->assertSame(['FAILED', 'OPEN'], [WhatsAppMessage::admin()->where('id', $id)->value('status'), $row->refresh()->status]);
        $this->assertSame([$t['user']->id], Alert::admin()->where('tenantId', $t['tenant']->id)->where('title', 'like', 'A mensagem para % não saiu')->pluck('userId')->all());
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

    public function test_o_que_chegou_durante_a_queda_volta_como_nao_lido_com_um_aviso_so(): void
    {
        $t = $this->office();
        [$c, $s] = $this->paired($t);
        [$answeredPhone, $blockedPhone, $newPhone] = ['5511912345678', '5511955554444', '5511933332222'];
        $closed = $this->chat($c, $s);
        $answered = $this->chat($c, $s, $answeredPhone);
        $blocked = $this->chat($c, $s, $blockedPhone);
        $closed->update(['unreadCount' => 0, 'status' => 'CLOSED']);
        $answered->update(['unreadCount' => 0]);
        $blocked->update(['unreadCount' => 0, 'blockedAt' => Carbon::now()]);
        Alert::admin()->where('tenantId', $c->tenantId)->delete();
        $this->travel(1)->minutes();
        $this->receive($s, 'session.status', ['status' => 'FAILED', 'data' => ['reason' => ['event' => 'LoggedOut', 'Reason' => 401]]]);
        $this->travel(40)->minutes();
        $this->pairing($t, ['connectionId' => $c->id]);
        $this->working($s);
        $this->assertSame('ACTIVE', $c->refresh()->status);

        $ago = static fn (int $minutes) => ['timestamp' => Carbon::now()->subMinutes($minutes)->getTimestamp()];
        $written = $ago(20)['timestamp'];
        $this->waha = [
            'GET /api/[^/]+/chats$' => array_map(static fn (string $phone) => ['id' => $phone.'@c.us'], [self::CLIENT, $answeredPhone, $blockedPhone, $newPhone]),
            'GET /api/[^/]+/chats/'.self::CLIENT => [self::text('Preciso falar com vocês', extra: ['timestamp' => $written]), self::text('De antes da queda', extra: $ago(3 * 1440))],
            'GET /api/[^/]+/chats/'.$answeredPhone => [
                self::text('Já resolveram?', $answeredPhone, $ago(30)),
                self::text('Sim, tudo certo', $answeredPhone, $ago(10) + ['fromMe' => true, 'id' => "true_{$answeredPhone}@c.us_CELULAR"]),
            ],
            'GET /api/[^/]+/chats/'.$blockedPhone => [self::text('Oi?', $blockedPhone, $ago(20))],
            'GET /api/[^/]+/chats/'.$newPhone => [self::text('Vi o site de vocês', $newPhone, $ago(15))],
        ];
        $import = static fn (int $round) => Ctx::runAsTenant($c->tenantId, static fn () => app(QrHistory::class)->import(['id' => $c->id, 'round' => $round, 'offset' => 0, 'since' => cache('whatsapp:qr:import:'.$c->id)], new JobHandle('t', QrHistory::JOB_IMPORT, [], 0, 5)));
        $import(1);
        // O celular manda o histórico em várias passadas: o que já entrou não conta de novo.
        $import(2);

        $closed->refresh();
        $this->assertSame([1, 'OPEN', $written], [$closed->unreadCount, $closed->status, $closed->lastMessageAt->getTimestamp()]);
        $this->assertSame(['De antes da queda' => true, 'Bom dia' => false, 'Preciso falar com vocês' => false], WhatsAppMessage::admin()->where('conversationId', $closed->id)->orderBy('sentAt')->pluck('isHistory', 'body')->all());
        $this->assertSame([0, 0], [$answered->refresh()->unreadCount, $blocked->refresh()->unreadCount]);
        $this->assertSame(1, WhatsAppConversation::admin()->where('connectionId', $c->id)->where('waId', $newPhone)->value('unreadCount'));
        $this->assertSame([1, 0], [
            Alert::admin()->where('tenantId', $c->tenantId)->where('link', '/app/crm/conversas')->count(), Alert::admin()->where('tenantId', $c->tenantId)->where('link', 'like', '/app/crm/conversas/%')->count(),
        ]);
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
