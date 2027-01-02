<?php

namespace Tests\Feature;

use App\Core\Context\Ctx;
use App\Core\Services\SettingsService;
use App\Models\Tag;
use App\Models\UserPreference;
use App\Models\WebPushSubscription;
use App\Models\WhatsAppConversation;
use App\Models\WhatsAppConversationState;
use App\Models\WhatsAppMessage;
use App\Modules\Alerts\WebPushClient;
use App\Modules\WhatsApp\BrowserPush;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

/** Menu das conversas (fixar, silenciar, listas, bloquear, limpar, apagar) e notificações do navegador. */
class WhatsAppAcoesTest extends TestCase
{
    use WhatsAppFixtures;

    private const KEY = 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4';

    protected function setUp(): void
    {
        parent::setUp();
        $this->platform();
    }

    /** @return array<string, mixed> */
    private static function browser(string $id): array
    {
        return ['endpoint' => 'https://fcm.googleapis.com/fcm/send/'.$id, 'keys' => ['p256dh' => self::KEY, 'auth' => 'BTBZMqHH6r4Tts7J_aSIgg']];
    }

    /** @return int notificações enviadas */
    private function push(WhatsAppConversation $c, string $kind = BrowserPush::MESSAGE): int
    {
        $data = ['id' => $c->id, 'kind' => $kind, 'messageId' => self::lastMessage($c)->id, 'emoji' => '👍'];

        return Ctx::runAsTenant($c->tenantId, static fn () => app(BrowserPush::class)->run($data));
    }

    public function test_fixa_ate_tres_conversas_no_topo(): void
    {
        $t = $this->office();
        $n = $this->number($t);
        $ids = array_map(fn ($i) => $this->conversation($n, '551198765432'.$i)->id, range(1, 4));
        foreach (array_slice($ids, 0, 3) as $id) {
            $t['client']->patch("/whatsapp/conversations/$id/state", ['pinned' => true])->assertOk()->assertJsonPath('pinned', true);
        }
        $t['client']->patch("/whatsapp/conversations/{$ids[3]}/state", ['pinned' => true])->assertStatus(422);
        $listed = array_column($t['client']->get('/whatsapp/conversations')->json('items'), 'id');
        $this->assertSame([$ids[2], $ids[1], $ids[0], $ids[3]], $listed);
    }

    public function test_marca_como_nao_lida_e_abrir_tira_a_marca(): void
    {
        $t = $this->office();
        $c = $this->conversation($this->number($t));
        $t['client']->post("/whatsapp/conversations/{$c->id}/read")->assertStatus(204);
        $this->assertSame([], $t['client']->get('/whatsapp/conversations?box=UNREAD')->json('items'));
        $t['client']->patch("/whatsapp/conversations/{$c->id}/state", ['unread' => true])->assertOk();
        $this->assertSame(1, $t['client']->get('/whatsapp/summary')->json('unread'));
        $this->assertCount(1, $t['client']->get('/whatsapp/conversations?box=UNREAD')->json('items'));
        $t['client']->post("/whatsapp/conversations/{$c->id}/read")->assertStatus(204);
        $this->assertSame(0, $t['client']->get('/whatsapp/summary')->json('unread'));
    }

    public function test_lista_usa_a_etiqueta_e_some_com_ela(): void
    {
        $t = $this->office();
        $c = $this->conversation($this->number($t));
        $tag = Tag::admin()->create(['tenantId' => $t['tenant']->id, 'name' => 'Urgentes', 'color' => 'red']);
        $t['client']->put("/whatsapp/conversations/{$c->id}/lists", ['tagIds' => [$tag->id]])->assertOk()->assertJsonPath('lists.0.name', 'Urgentes');
        $this->assertSame([$tag->id], array_column($t['client']->get('/whatsapp/summary')->json('lists'), 'id'));
        $this->assertCount(1, $t['client']->get('/whatsapp/conversations?tagId='.$tag->id)->json('items'));
        $this->assertSame(['CONTACT' => 0, 'MATTER' => 0, 'CONSULTATION' => 0, 'CONVERSATION' => 1], $t['client']->get('/tags')->json('0.usage'));
        $t['client']->del('/tags/'.$tag->id)->assertStatus(204);
        $this->assertSame([], $c->refresh()->tagIds);
    }

    public function test_bloqueia_na_meta_e_impede_o_envio(): void
    {
        $t = $this->office();
        $n = $this->number($t);
        $c = $this->conversation($n);
        Http::fake(['*/block_users*' => Http::response(['messaging_product' => 'whatsapp', 'block_users' => ['added_users' => [['input' => $c->waId]]]])]);
        $t['client']->post("/whatsapp/conversations/{$c->id}/block", ['blocked' => true])->assertOk()->assertJsonPath('blocked', true);
        Http::assertSent(static fn (Request $r) => $r->method() === 'POST' && $r['block_users'] === [['user' => $c->waId]]);
        $t['client']->post("/whatsapp/conversations/{$c->id}/messages", ['clientId' => 'cliente-12345', 'body' => 'Oi'])->assertStatus(422);
        $t['client']->del("/whatsapp/conversations/{$c->id}")->assertStatus(422);
        $t['client']->post("/whatsapp/conversations/{$c->id}/block", ['blocked' => false])->assertOk()->assertJsonPath('blocked', false);
    }

    public function test_recusa_da_meta_nao_marca_o_bloqueio(): void
    {
        $t = $this->office();
        $c = $this->conversation($this->number($t));
        Http::fake(['*/block_users*' => Http::response(['block_users' => ['failed_users' => [['input' => $c->waId, 'errors' => [['code' => 131047, 'message' => 'Re-engagement message']]]]]])]);
        $t['client']->post("/whatsapp/conversations/{$c->id}/block", ['blocked' => true])->assertStatus(422);
        $this->assertNull($c->refresh()->blockedAt);
    }

    public function test_limpar_apaga_as_mensagens_e_apagar_tira_a_conversa(): void
    {
        $t = $this->office();
        $c = $this->conversation($this->number($t));
        $t['client']->patch("/whatsapp/conversations/{$c->id}/state", ['favorite' => true])->assertOk();
        $t['client']->post("/whatsapp/conversations/{$c->id}/clear")->assertStatus(204);
        $this->assertSame(0, WhatsAppMessage::admin()->where('conversationId', $c->id)->count());
        $this->assertNull($c->refresh()->lastPreview);
        $t['client']->del("/whatsapp/conversations/{$c->id}")->assertStatus(204);
        $this->assertNull(WhatsAppConversation::admin()->find($c->id));
        $this->assertSame(0, WhatsAppConversationState::admin()->where('conversationId', $c->id)->count());
    }

    public function test_notifica_o_navegador_conforme_as_preferencias(): void
    {
        app(WebPushClient::class)->ensureKeys();
        $t = $this->office();
        $c = $this->conversation($this->number($t), body: 'Preciso de ajuda');
        $t['client']->post('/whatsapp/push', self::browser('ok'))->assertStatus(204);
        Http::fake(['fcm.googleapis.com/*' => Http::response('', 201)]);

        $this->assertSame(1, $this->push($c));
        Http::assertSent(static fn (Request $r) => str_starts_with($r->header('Authorization')[0], 'vapid t=') && $r->header('Content-Encoding')[0] === 'aes128gcm' && ! str_contains($r->body(), 'ajuda'));
        // Reações começam desligadas.
        $this->assertSame(0, $this->push($c, BrowserPush::REACTION));
        $t['client']->put('/me/preferences', ['notificationPrefs' => ['whatsappWeb' => ['reactions' => true]]])->assertOk();
        $this->assertSame(1, $this->push($c, BrowserPush::REACTION));
        // Silenciada: só a passagem do Orvya IA para a equipe.
        $t['client']->patch("/whatsapp/conversations/{$c->id}/state", ['mute' => 'ALWAYS'])->assertOk()->assertJsonPath('muted', true);
        $this->assertSame(0, $this->push($c));
        $this->assertSame(1, $this->push($c, BrowserPush::HANDOFF));
        $t['client']->patch("/whatsapp/conversations/{$c->id}/state", ['mute' => null])->assertOk()->assertJsonPath('muted', false);
        // Lida antes de o envio rodar.
        $t['client']->post("/whatsapp/conversations/{$c->id}/read")->assertStatus(204);
        $this->assertSame(0, $this->push($c));
    }

    public function test_navegador_cancelado_ou_sem_sessao_deixa_de_receber(): void
    {
        app(WebPushClient::class)->ensureKeys();
        $t = $this->office();
        $c = $this->conversation($this->number($t));
        $t['client']->post('/whatsapp/push', self::browser('foi'))->assertStatus(204);
        Http::fake(['fcm.googleapis.com/*' => Http::response('', 410)]);
        $this->assertSame(0, $this->push($c));
        $this->assertSame(0, WebPushSubscription::admin()->where('endpoint', self::browser('foi')['endpoint'])->count());

        $t['client']->post('/whatsapp/push', self::browser('sai'))->assertStatus(204);
        $t['client']->post('/auth/logout');
        $this->assertSame(0, $this->push($c));
    }

    public function test_endereco_que_nao_e_de_navegador_e_recusado(): void
    {
        $t = $this->office();
        $t['client']->post('/whatsapp/push', ['endpoint' => 'https://127.0.0.1/x'] + self::browser('x'))->assertStatus(422);
    }

    public function test_as_chaves_nascem_uma_vez(): void
    {
        $push = app(WebPushClient::class);
        $push->ensureKeys();
        $key = $push->publicKey();
        $push->ensureKeys();
        $this->assertSame($key, $push->publicKey());
        $stored = app(SettingsService::class)->get(WebPushClient::SETTING);
        $this->assertStringNotContainsString('PRIVATE KEY', (string) json_encode($stored));
        $this->assertTrue(BrowserPush::prefs(UserPreference::admin()->first()?->notificationPrefs)['sound']);
    }
}
