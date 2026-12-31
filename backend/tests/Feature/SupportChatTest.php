<?php

namespace Tests\Feature;

use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/** O Atendimento próprio, removido em 08/12/2026, e o chat do atendimento no app, em 31/12/2026. */
class SupportChatTest extends TestCase
{
    public function test_rotas_e_tabelas_do_atendimento_removidas(): void
    {
        $admin = $this->createSuperAdmin();
        foreach (['/superadmin/support/conversations', '/superadmin/support/inboxes', '/superadmin/libredesk', '/superadmin/integrations/whatsapp', '/superadmin/captain/assistants', '/me/whatsapp', '/widget/messages'] as $path) {
            $this->assertSame(404, $admin['client']->get($path)->status(), $path);
        }
        $this->assertArrayNotHasKey('supportChat', $admin['client']->get('/auth/me')->assertOk()->json());
        // `CaptainAssistant` saiu desta lista: o nome voltou, com outro dono, na base de conhecimento do Orvya IA
        // (migrations de 08/12/2026). O WhatsApp também voltou, no CRM dos escritórios (28/12/2026), com
        // tabelas e rota próprias. O que o Atendimento removido deixaria para trás são as tabelas Support* e a rota dos
        // assistentes de caixa de entrada, conferida acima.
        $tables = DB::connection('owner')->select("SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_name LIKE 'Support%'");
        $this->assertSame([], $tables);
    }
}
