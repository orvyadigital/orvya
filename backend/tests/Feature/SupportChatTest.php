<?php

namespace Tests\Feature;

use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/** O chat do suporte e as ferramentas do sistema de atendimento (12/2026) e o Atendimento próprio (08/12/2026), removidos. */
class SupportChatTest extends TestCase
{
    public function test_sem_chat_de_suporte_nem_ferramentas_do_atendimento(): void
    {
        foreach ([$this->createTenantWithOwner(), $this->createSuperAdmin()] as $account) {
            $body = $account['client']->get('/auth/me')->assertOk()->json();
            $this->assertArrayHasKey('supportChat', $body, 'o campo continua na resposta da API');
            $this->assertNull($body['supportChat']);
        }
        $this->call('GET', '/api/atende/ferramentas')->assertNotFound();
        $this->call('POST', '/api/atende/ferramentas/orvya_confirmar')->assertNotFound();
        $this->call('POST', '/api/v1/mcp/atendimento')->assertNotFound();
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
