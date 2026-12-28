<?php

namespace Tests\Feature;

use App\Core\Context\Ctx;
use App\Core\Context\RequestCtx;
use App\Core\Jobs\JobHandle;
use App\Core\Services\SettingsService;
use App\Core\Support\Crypto;
use App\Models\WebhookEvent;
use App\Models\WhatsAppConnection;
use App\Models\WhatsAppConversation;
use App\Models\WhatsAppMessage;
use App\Modules\WhatsApp\WebhookService;
use App\Modules\WhatsApp\WhatsAppPlatform;
use Illuminate\Support\Carbon;
use Illuminate\Testing\TestResponse;

/**
 * WhatsApp dos escritórios sem falar com a Meta: o aplicativo da plataforma, um número conectado e os eventos assinados
 * como ela assina. Quem envia mensagem fixa a resposta da Graph API com `Http::fake`. A configuração é global e sai no
 * fim de cada teste.
 */
trait WhatsAppFixtures
{
    protected const APP_ID = '900000000000001';

    protected const CONFIG_ID = '900000000000002';

    protected string $appSecret = '0123456789abcdef0123456789abcdef';

    protected function tearDown(): void
    {
        app(SettingsService::class)->remove(WhatsAppPlatform::KEY);
        app(SettingsService::class)->remove(WhatsAppPlatform::KEY.'.lastTest');
        app(SettingsService::class)->remove(WhatsAppPlatform::KEY.'.webhook');
        parent::tearDown();
    }

    /** @param list<string> $tenantIds */
    protected function platform(string $release = 'ALL', array $tenantIds = [], ?string $transcriptionKey = null): void
    {
        app(SettingsService::class)->set(WhatsAppPlatform::KEY, [
            'appId' => self::APP_ID, 'configId' => self::CONFIG_ID, 'appSecretEnc' => Crypto::encrypt($this->appSecret), 'verifyTokenEnc' => Crypto::encrypt('verificacao-de-teste'),
            'transcriptionKeyEnc' => $transcriptionKey !== null ? Crypto::encrypt($transcriptionKey) : null, 'release' => $release, 'tenantIds' => $tenantIds,
        ], null);
    }

    /** Escritório com o módulo liberado e o limite de números pedido. @return array<string, mixed> */
    protected function office(int $numbers = 2): array
    {
        $t = $this->createTenantWithOwner();
        $this->setPlanFunctions($t['tenant']->id, ['whatsapp' => true])->update(['whatsappNumbers' => $numbers]);

        return $t;
    }

    protected static function digits(int $length = 15): string
    {
        return '1'.str_pad((string) random_int(0, 10 ** min(17, $length - 1) - 1), $length - 1, '0', STR_PAD_LEFT);
    }

    /** @param array<string, mixed> $extra */
    protected function number(array $t, array $extra = []): WhatsAppConnection
    {
        return WhatsAppConnection::admin()->create($extra + [
            'tenantId' => $t['tenant']->id, 'name' => 'Recepção', 'mode' => 'COEXISTENCE', 'wabaId' => self::digits(), 'phoneNumberId' => self::digits(),
            'displayPhone' => '+55 11 4000-0000', 'tokenEnc' => Crypto::encrypt('token-de-teste'), 'status' => 'ACTIVE', 'connectedAt' => Carbon::now(),
        ])->refresh();
    }

    /** @param array<string, mixed> $body */
    protected function webhook(array $body, ?string $signature = null): TestResponse
    {
        $raw = (string) json_encode($body, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);

        return $this->call('POST', '/api/v1/webhooks/whatsapp', [], [], [], [
            'CONTENT_TYPE' => 'application/json', 'HTTP_ACCEPT' => 'application/json', 'HTTP_X_HUB_SIGNATURE_256' => $signature ?? 'sha256='.hash_hmac('sha256', $raw, $this->appSecret),
        ], $raw);
    }

    /** @param array<string, mixed> $value */
    protected static function change(WhatsAppConnection $c, string $field, array $value): array
    {
        return ['object' => 'whatsapp_business_account', 'entry' => [['id' => $c->wabaId, 'changes' => [[
            'field' => $field, 'value' => ['messaging_product' => 'whatsapp', 'metadata' => ['display_phone_number' => '551140000000', 'phone_number_id' => $c->phoneNumberId]] + $value,
        ]]]]];
    }

    /** @param array<string, mixed> $extra */
    protected static function textMessage(string $from, string $body, ?string $wamid = null, ?Carbon $at = null, array $extra = []): array
    {
        return $extra + ['from' => $from, 'id' => $wamid ?? 'wamid.'.self::uid(8), 'timestamp' => (string) ($at ?? Carbon::now())->getTimestamp(), 'type' => 'text', 'text' => ['body' => $body]];
    }

    /** Recebe o evento e processa o que ele deixou na fila deste número. @param array<string, mixed> $value */
    protected function deliver(WhatsAppConnection $c, string $field, array $value, int $attempt = 0): void
    {
        $this->webhook(self::change($c, $field, $value))->assertOk();
        $this->processEvents($c, $attempt);
    }

    protected function processEvents(WhatsAppConnection $c, int $attempt = 0): void
    {
        foreach (WebhookEvent::admin()->where('provider', WebhookService::PROVIDER)->where('externalId', 'like', $c->id.':%')->where('status', 'RECEIVED')->orderBy('receivedAt')->pluck('id') as $id) {
            app(WebhookService::class)->process($id, new JobHandle('t', WebhookService::JOB, ['id' => $id], $attempt, WebhookService::ATTEMPTS));
        }
        Ctx::enter(new RequestCtx('test'));
    }

    /** Conversa com uma mensagem do cliente recebida agora (janela de 24 horas aberta). */
    protected function conversation(WhatsAppConnection $c, string $from = '5511987654321', string $body = 'Bom dia'): WhatsAppConversation
    {
        $this->deliver($c, 'messages', ['contacts' => [['wa_id' => $from, 'profile' => ['name' => 'Ana do WhatsApp']]], 'messages' => [self::textMessage($from, $body)]]);

        return WhatsAppConversation::admin()->where('connectionId', $c->id)->where('waId', $from)->firstOrFail();
    }

    protected static function lastMessage(WhatsAppConversation $c): WhatsAppMessage
    {
        return WhatsAppMessage::admin()->where('conversationId', $c->id)->orderByDesc('sentAt')->orderByDesc('seq')->firstOrFail();
    }
}
