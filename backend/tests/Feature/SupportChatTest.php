<?php

namespace Tests\Feature;

use App\Modules\Atende\AtendeIdentity;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/** O chat do atendimento no app (`supportChat` do /auth/me) e o Atendimento próprio, removido em 08/12/2026. */
class SupportChatTest extends TestCase
{
    public function test_chat_do_app_com_o_login_assinado(): void
    {
        $owner = $this->createTenantWithOwner();
        $chat = static fn () => $owner['client']->get('/auth/me')->assertOk()->json('supportChat');
        $this->assertNull($chat(), 'sem configuração: sem chat');

        config(['orvya.atende.url' => 'https://atende.exemplo.com', 'orvya.atende.inbox_id' => 'caixa-1']);
        $this->assertNull($chat(), 'sem o segredo, ninguém seria identificado: sem chat');

        config(['orvya.atende.secret' => 'segredo']);
        $this->assertSame(['https://atende.exemplo.com', 'caixa-1'], [$chat()['baseUrl'], $chat()['inboxId']]);
        [$header, $payload, $signature] = explode('.', $chat()['userJwt']);
        $decode = static fn (string $part) => base64_decode(strtr($part, '-_', '+/'));
        $this->assertSame(hash_hmac('sha256', "$header.$payload", 'segredo', true), $decode($signature));
        $claims = json_decode($decode($payload), true);
        $this->assertSame(AtendeIdentity::externalIdFor($owner['user']->id), $claims['external_user_id']);
        $this->assertSame($owner['email'], $claims['email']);
        $this->assertGreaterThan(time(), $claims['exp']);

        $this->assertNull($this->createSuperAdmin()['client']->get('/auth/me')->assertOk()->json('supportChat'), 'a equipe da plataforma não usa o chat');
    }

    public function test_rotas_e_tabelas_do_atendimento_removidas(): void
    {
        $admin = $this->createSuperAdmin();
        foreach (['/superadmin/support/conversations', '/superadmin/support/inboxes', '/superadmin/libredesk', '/superadmin/integrations/whatsapp', '/superadmin/captain/assistants', '/me/whatsapp', '/widget/messages'] as $path) {
            $this->assertSame(404, $admin['client']->get($path)->status(), $path);
        }
        // `CaptainAssistant` saiu desta lista: o nome voltou, com outro dono, na base de conhecimento do Orvya IA
        // (migrations de 08/12/2026). O WhatsApp também voltou, no CRM dos escritórios (28/12/2026), com
        // tabelas e rota próprias. O que o Atendimento removido deixaria para trás são as tabelas Support* e a rota dos
        // assistentes de caixa de entrada, conferida acima.
        $tables = DB::connection('owner')->select("SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_name LIKE 'Support%'");
        $this->assertSame([], $tables);
    }
}
