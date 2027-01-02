<?php

namespace Tests\Feature;

use App\Core\Context\Ctx;
use App\Core\Services\SettingsService;
use App\Models\Alert;
use App\Models\CaptainAssistant;
use App\Models\Matter;
use App\Models\WhatsAppConnection;
use App\Models\WhatsAppConversation;
use App\Models\WhatsAppMessage;
use App\Modules\Captain\CaptainSettings;
use App\Modules\Captain\Office\FakeOfficeLlm;
use App\Modules\Captain\Office\OfficeLlm;
use App\Modules\Captain\Office\OfficePolicy;
use App\Modules\WhatsApp\ReplyAssistant;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

/** Orvya IA nas conversas: sugere sem enviar, responde sozinho só com a base e passa para a equipe quando deve. */
class WhatsAppOrvyaIaTest extends TestCase
{
    use WhatsAppFixtures {
        tearDown as private whatsappTearDown;
    }

    private FakeOfficeLlm $llm;

    protected function setUp(): void
    {
        parent::setUp();
        $this->llm = new FakeOfficeLlm;
        $this->app->instance(OfficeLlm::class, $this->llm);
        config(['orvya.captain.anthropic_key' => 'sk-ant-plataforma-'.str_repeat('x', 20)]);
        $this->createSuperAdmin()['client']->put('/superadmin/captain/offices/policy', ['enabled' => true])->assertOk();
        $this->platform();
        Http::fake(['graph.facebook.com/*' => static fn () => Http::response(['messages' => [['id' => 'wamid.'.self::uid(8)]]])]);
    }

    protected function tearDown(): void
    {
        app(SettingsService::class)->remove(OfficePolicy::KEY);
        app(SettingsService::class)->remove(OfficePolicy::CATALOG_KEY);
        app(SettingsService::class)->remove(CaptainSettings::KEY);
        $this->whatsappTearDown();
    }

    /** @return array{0: array<string, mixed>, 1: WhatsAppConversation} */
    private function scenario(string $mode, string $body = 'Quais documentos preciso levar?'): array
    {
        $t = $this->office();
        $assistant = CaptainAssistant::admin()->create(['tenantId' => $t['tenant']->id, 'name' => 'Recepção', 'enabled' => true, 'createdById' => $t['user']->id]);
        $n = $this->number($t, ['aiMode' => $mode, 'aiAssistantId' => $assistant->id]);

        return [$t, $this->conversation($n, body: $body)];
    }

    private function answer(WhatsAppConversation $c, ?string $messageId = null): void
    {
        $messageId ??= self::lastMessage($c)->id;
        Ctx::runAsTenant($c->tenantId, static fn () => app(ReplyAssistant::class)->run($c->id, $messageId, 0));
    }

    private static function sent(WhatsAppConversation $c): array
    {
        return WhatsAppMessage::admin()->where('conversationId', $c->id)->where('origin', 'AI')->orderBy('seq')->pluck('body')->all();
    }

    public function test_sugestao_volta_para_a_caixa_e_nada_e_enviado(): void
    {
        [$t, $c] = $this->scenario('SUGGEST');
        $this->llm->script = [['text' => 'Leve **RG** e comprovante.']];
        $t['client']->post("/whatsapp/conversations/{$c->id}/suggest")->assertSuccessful()->assertJsonPath('text', 'Leve *RG* e comprovante.');
        Http::assertNothingSent();
        // Só a base de conhecimento: nada que leia ou altere os dados do escritório.
        $this->assertSame(['buscar_na_base'], $this->llm->calls[0]['tools']);
    }

    public function test_desligada_para_o_numero_nao_sugere(): void
    {
        [$t, $c] = $this->scenario('OFF');
        $t['client']->post("/whatsapp/conversations/{$c->id}/suggest")->assertStatus(422)->assertJsonPath('error.code', 'WHATSAPP_AI_OFF');
        $this->assertSame([], $this->llm->calls);
    }

    public function test_responde_sozinho_uma_vez_e_se_apresenta(): void
    {
        [$t, $c] = $this->scenario('AUTO');
        $this->llm->script = [['text' => 'Leve RG e comprovante.']];
        $id = self::lastMessage($c)->id;
        $this->answer($c, $id);
        $this->answer($c, $id);
        $sent = self::sent($c);
        $this->assertCount(1, $sent);
        $this->assertStringContainsString('assistente virtual de '.$t['tenant']->name, $sent[0]);
        $this->assertStringEndsWith('Leve RG e comprovante.', $sent[0]);
        $this->assertSame(['buscar_na_base', 'passar_para_equipe'], $this->llm->calls[0]['tools']);
    }

    public function test_passa_para_a_equipe_avisa_no_sino_e_para(): void
    {
        [$t, $c] = $this->scenario('AUTO', 'Quero falar com um advogado, é urgente');
        $this->llm->script = [['tools' => [['passar_para_equipe', ['motivo' => 'Pediu um advogado com urgência']]], 'text' => 'Alguém da equipe vai continuar o atendimento.']];
        $this->answer($c);
        $this->assertSame(['HUMAN', 'Pediu um advogado com urgência'], [$c->refresh()->aiState, $c->handoffReason]);
        $this->assertTrue(Alert::admin()->where('userId', $t['user']->id)->where('link', '/app/crm/conversas/'.$c->id)->where('important', true)->exists());

        $this->conversation(WhatsAppConnection::admin()->findOrFail($c->connectionId), body: 'Oi?');
        $this->answer($c);
        $this->assertCount(1, $this->llm->calls);
    }

    public function test_nao_responde_por_cima_de_quem_ja_atende(): void
    {
        [$t, $c] = $this->scenario('AUTO');
        $id = self::lastMessage($c)->id;
        $t['client']->post("/whatsapp/conversations/{$c->id}/messages", ['clientId' => 'tela-humana', 'body' => 'Eu respondo'])->assertSuccessful();
        $this->answer($c, $id);
        $this->assertSame([], $this->llm->calls);
        $this->assertSame([], self::sent($c));
    }

    public function test_segredo_de_justica_fica_fora_do_orvya_ia(): void
    {
        [$t, $c] = $this->scenario('AUTO');
        $matter = Matter::admin()->create(['tenantId' => $t['tenant']->id, 'type' => 'CASE', 'title' => 'Processo sigiloso', 'judicialSecrecy' => true, 'visibility' => 'PUBLIC', 'responsibleId' => $t['user']->id, 'createdById' => $t['user']->id]);
        WhatsAppConversation::admin()->where('id', $c->id)->update(['matterId' => $matter->id]);
        $t['client']->post("/whatsapp/conversations/{$c->id}/suggest")->assertStatus(422)->assertJsonPath('error.code', 'CAPTAIN_SECRECY');
        $this->answer($c);
        $this->assertSame([], $this->llm->calls);
        $this->assertSame('HUMAN', $c->refresh()->aiState);
    }

    public function test_falha_da_ia_passa_para_a_equipe_sem_escrever_ao_cliente(): void
    {
        // Nem a resposta que parou no meio vai ao cliente.
        foreach ([['throw' => ['UPSTREAM', 'fora do ar']], ['text' => 'Leve RG, comprovante e', 'cut' => true]] as $step) {
            [, $c] = $this->scenario('AUTO');
            $this->llm->script = [$step];
            $this->answer($c);
            $this->assertSame([], self::sent($c));
            $this->assertSame('HUMAN', $c->refresh()->aiState);
        }
        Http::assertNotSent(static fn (Request $r) => str_contains($r->url(), '/messages'));
    }

    public function test_modulo_desligado_pela_plataforma_cala_a_resposta_automatica(): void
    {
        [, $c] = $this->scenario('AUTO');
        $this->platform('OFF');
        $this->answer($c);
        $this->assertSame([], $this->llm->calls);
        $this->assertSame([], self::sent($c));
    }

    public function test_numero_sem_autorizacao_da_meta_avisa_a_equipe_em_vez_da_ia(): void
    {
        [$t, $c] = $this->scenario('AUTO');
        $n = WhatsAppConnection::admin()->findOrFail($c->connectionId);
        $n->update(['status' => 'RECONNECT_REQUIRED']);
        $c->update(['unreadCount' => 0]);
        $this->conversation($n, body: 'Alguém aí?');
        $this->assertTrue(Alert::admin()->where('userId', $t['user']->id)->where('link', '/app/crm/conversas/'.$c->id)->exists());
    }

    public function test_audio_sem_transcricao_antes_do_texto_passa_para_a_equipe(): void
    {
        [, $c] = $this->scenario('AUTO', 'Tenho audiência amanhã');
        self::lastMessage($c)->update(['type' => 'voice', 'body' => null, 'mediaStatus' => 'READY', 'transcriptStatus' => 'FAILED']);
        $this->conversation(WhatsAppConnection::admin()->findOrFail($c->connectionId), body: 'Pode me ajudar?');
        $this->answer($c);
        $this->assertSame([], $this->llm->calls);
        $this->assertSame(['HUMAN', 'O áudio não foi entendido.'], [$c->refresh()->aiState, $c->handoffReason]);
    }

    public function test_resposta_automatica_que_a_meta_nao_entregou_passa_para_a_equipe(): void
    {
        [$t, $c] = $this->scenario('AUTO');
        $this->llm->script = [['text' => 'Leve RG e comprovante.']];
        $this->answer($c);
        $sent = self::lastMessage($c);
        $this->assertSame('AI', $sent->origin);
        $this->deliver(WhatsAppConnection::admin()->findOrFail($c->connectionId), 'messages', ['statuses' => [['id' => $sent->wamid, 'status' => 'failed', 'timestamp' => (string) time(), 'errors' => [['code' => 131042]]]]]);
        $c->refresh();
        $this->assertSame(['HUMAN', 1], [$c->aiState, $c->unreadCount]);
        $this->assertTrue(Alert::admin()->where('userId', $t['user']->id)->where('link', '/app/crm/conversas/'.$c->id)->where('important', true)->exists());
    }
}
