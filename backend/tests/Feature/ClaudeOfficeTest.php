<?php

namespace Tests\Feature;

use App\Core\Services\SettingsService;
use App\Core\Support\Crypto;
use App\Models\CaptainAccount;
use App\Models\CaptainUsage;
use App\Modules\Captain\Claude\ClaudeSetup;
use App\Modules\Captain\Office\FakeOfficeLlm;
use App\Modules\Captain\Office\OfficeLlm;
use App\Modules\Captain\Office\OfficeLlmCli;
use App\Modules\Captain\Office\OfficeLlmException;
use App\Modules\Captain\Office\OfficePolicy;
use Tests\TestCase;

/** Conta do Claude de cada escritório (docs/modulos/claude.md). O terminal e o CLI são falsos: nada sai do teste. */
class ClaudeOfficeTest extends TestCase
{
    private const TOKEN = 'sk-ant-oat01-escritorio-fim9';

    private FakeOfficeLlm $llm;

    protected function setUp(): void
    {
        parent::setUp();
        $this->llm = new FakeOfficeLlm;
        $this->app->instance(OfficeLlm::class, $this->llm);
        config(['orvya.captain.anthropic_key' => 'sk-ant-plataforma-'.str_repeat('x', 20)]);
        $this->createSuperAdmin()['client']->put('/superadmin/captain/offices/policy', ['enabled' => true])->assertOk();
        $setup = $this->mock(ClaudeSetup::class);
        $setup->shouldReceive('start')->andReturn('https://claude.ai/oauth/authorize?teste');
        $setup->shouldReceive('submit')->andReturn(self::TOKEN);
        $setup->shouldReceive('cancel');
    }

    protected function tearDown(): void
    {
        app(SettingsService::class)->remove(OfficePolicy::KEY);
        parent::tearDown();
    }

    private function cli(?OfficeLlmException $failure = null): void
    {
        $cli = $this->mock(OfficeLlmCli::class);
        $cli->shouldReceive('validateKey')->with(self::TOKEN)->andReturn(true);
        $run = $cli->shouldReceive('run')->withArgs(static fn (string $key) => $key === self::TOKEN);
        $failure !== null
            ? $run->andThrow($failure)
            : $run->andReturn(['text' => 'pelo Claude do escritório', 'tools' => [], 'inputTokens' => 1000, 'outputTokens' => 500]);
    }

    public function test_cada_escritorio_conecta_a_propria_conta_e_so_ele_responde_por_ela(): void
    {
        $this->cli();
        $a = $this->createTenantWithOwner();
        $b = $this->createTenantWithOwner();
        $a['client']->post('/captain/claude/connection/start')->assertOk()->assertJsonPath('url', 'https://claude.ai/oauth/authorize?teste');
        $a['client']->post('/captain/claude/connection/code', ['code' => 'sem-o-meio'])->assertStatus(422);
        $r = $a['client']->post('/captain/claude/connection/code', ['code' => 'codigo#estado'])->assertOk()
            ->assertJsonPath('connected', true)->assertJsonPath('tokenLast4', 'fim9');
        $this->assertStringNotContainsString(self::TOKEN, (string) $r->getContent());

        $saved = CaptainAccount::admin()->where('tenantId', $a['tenant']->id)->first();
        $this->assertNotSame(self::TOKEN, $saved->claudeTokenEnc);
        $this->assertSame(self::TOKEN, Crypto::decrypt($saved->claudeTokenEnc));

        // Sem saldo, o escritório que conectou continua, sem custo para a plataforma e sem créditos.
        $a['client']->put('/captain/account', ['monthlyCreditLimit' => 0])->assertOk();
        $a['client']->post('/captain/tasks/rewrite', ['operation' => 'fix', 'text' => 'a'])->assertOk();
        $usage = CaptainUsage::admin()->where('tenantId', $a['tenant']->id)->first();
        $this->assertSame([0.0, 0.0], [(float) $usage->credits, (float) $usage->costUsd]);

        $b['client']->get('/captain/claude/connection')->assertOk()->assertJsonPath('connected', false);
        $this->llm->script = [['text' => 'pela plataforma']];
        $b['client']->post('/captain/tasks/rewrite', ['operation' => 'fix', 'text' => 'a'])->assertOk();

        $a['client']->delete('/captain/claude/connection')->assertOk()->assertJsonPath('connected', false);
        $this->assertNull($saved->fresh()->claudeTokenEnc);
    }

    public function test_conta_recusada_sai_e_pede_para_conectar_de_novo_sem_usar_a_chave_da_plataforma(): void
    {
        $this->cli(new OfficeLlmException('AUTH', 'token recusado'));
        $t = $this->createTenantWithOwner();
        $t['client']->post('/captain/claude/connection/code', ['code' => 'codigo#estado'])->assertOk();
        $t['client']->post('/captain/tasks/rewrite', ['operation' => 'fix', 'text' => 'a'])->assertStatus(422)->assertJsonPath('error.code', 'CLAUDE_RECONNECT');
        $t['client']->get('/captain/claude/connection')->assertOk()->assertJsonPath('connected', false)->assertJsonPath('refused', true);
    }

    /** O CLI move o cursor no lugar dos espaços e redesenha só o que mudou: as letras que já estavam na tela não voltam. */
    public function test_a_tela_do_terminal_e_lida_como_a_pessoa_a_ve(): void
    {
        $this->assertSame("That doesn't look like the full code.", ClaudeSetup::screen("\n\x1b[38;5;211mThat\x1b[6Gdoesn't\x1b[14Glook\x1b[19Glike\x1b[24Gthe\x1b[28Gfull\x1b[33Gcode.\x1b[39m"));
        $this->assertSame('sk-ant-oat01-abcdef', ClaudeSetup::screen("sk-ant-xxxxx-abc\r\x1b[7Coat01\x1b[1C\x1b[3Cdef"));
        $this->assertSame('ab', ClaudeSetup::screen("abcd\x1b[2D\x1b[K"));
        // Tela limpa ao terminar: o token ainda é encontrado.
        $this->assertStringContainsString('sk-ant-oat01-abc', ClaudeSetup::screen("sk-ant-oat01-abc\r\n\x1b[1A\x1b[2K"));
    }
}
