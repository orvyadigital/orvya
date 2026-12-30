<?php

namespace Tests\Feature;

use App\Models\Contact;
use App\Models\Matter;
use App\Models\Tag;
use App\Models\WhatsAppConversation;
use App\Models\WhatsAppMessage;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Http;
use Tests\ApiClient;
use Tests\TestCase;

/** Conversas do WhatsApp no Orvya IA: ler, vincular e enviar só depois do OK, com as regras da tela. */
class CaptainConversasTest extends TestCase
{
    use CaptainCartoes;
    use WhatsAppFixtures {
        tearDown as private clearWhatsApp;
    }

    protected function setUp(): void
    {
        parent::setUp();
        $this->startCaptain();
        $this->platform();
    }

    protected function tearDown(): void
    {
        $this->stopCaptain();
        $this->clearWhatsApp();
    }

    /** @param array<string, mixed> $t @param array<string, mixed> $data */
    private static function matter(array $t, array $data = []): Matter
    {
        return Matter::admin()->create($data + ['tenantId' => $t['tenant']->id, 'type' => 'LAWSUIT', 'title' => 'Souza x Banco', 'instance' => 'FIRST', 'visibility' => 'PUBLIC', 'responsibleId' => $t['user']->id, 'createdById' => $t['user']->id]);
    }

    /** @param array<string, mixed> $input */
    private function look(ApiClient $client, string $tool, array $input): mixed
    {
        $this->llm->script = [['tools' => [[$tool, $input]], 'text' => 'ok']];
        $client->post('/captain/copilot', ['message' => 'Consulte'])->assertOk();

        return end($this->llm->toolResults)['result'];
    }

    public function test_vincula_contato_e_processo_e_muda_a_conversa_num_cartao_so(): void
    {
        $t = $this->office();
        $c = $this->conversation($this->number($t));
        $contact = Contact::admin()->create(['tenantId' => $t['tenant']->id, 'kind' => 'PERSON', 'name' => 'Ana Lima', 'createdById' => $t['user']->id]);
        $matter = self::matter($t);
        $tag = Tag::admin()->create(['tenantId' => $t['tenant']->id, 'name' => 'Urgente', 'color' => 'red']);

        $p = $this->card($t['client'], 'editar_conversa', ['id' => $c->id, 'contatoId' => $contact->id, 'processoId' => $matter->id, 'situacao' => 'concluida', 'adicionarListas' => ['urgente'], 'fixada' => true, 'responsavel' => '']);
        $lines = self::lines($p['card']);
        $this->assertSame(['Ana Lima', 'Souza x Banco', 'Aberta -> Concluída', 'Urgente'], [$lines['Contato'], $lines['Processo'], $lines['Situação'], $lines['Listas']]);
        // Campo em branco não é pedido para tirar.
        $this->assertArrayNotHasKey('Responsável', $lines);
        $this->assertNull($c->refresh()->contactId);

        $this->assertSame('done', $this->answer($t['client'], $p)[0]['state']);
        $c = WhatsAppConversation::admin()->findOrFail($c->id);
        $this->assertSame([$contact->id, $matter->id, 'CLOSED', [$tag->id]], [$c->contactId, $c->matterId, $c->status, $c->tagIds]);

        $p = $this->card($t['client'], 'editar_conversa', ['id' => $c->id, 'processoId' => 'nenhum']);
        $this->assertSame('done', $this->answer($t['client'], $p)[0]['state']);
        $this->assertNull($c->refresh()->matterId);
    }

    public function test_mensagem_so_sai_depois_do_ok_com_o_texto_do_cartao(): void
    {
        $t = $this->office();
        $c = $this->conversation($this->number($t));
        Http::fake(['graph.facebook.com/*' => Http::response(['contacts' => [['wa_id' => '5511987654321']], 'messages' => [['id' => 'wamid.ia']]])]);

        $p = $this->card($t['client'], 'enviar_whatsapp', ['conversaId' => $c->id, 'texto' => 'A audiência foi remarcada.']);
        $this->assertSame('A audiência foi remarcada.', self::lines($p['card'])['Mensagem']);
        Http::assertNothingSent();
        $this->assertSame('denied', $this->answer($t['client'], $p, false)[0]['state']);
        Http::assertNothingSent();

        $p = $this->card($t['client'], 'enviar_whatsapp', ['conversaId' => $c->id, 'texto' => 'A audiência foi remarcada.']);
        $this->assertSame('done', $this->answer($t['client'], $p)[0]['state']);
        Http::assertSent(static fn (Request $r) => ($r['text']['body'] ?? null) === 'A audiência foi remarcada.');
        $this->assertSame($t['user']->id, $c->refresh()->assignedToId);
        $this->assertSame(1, WhatsAppMessage::admin()->where('conversationId', $c->id)->where('direction', 'OUT')->count());
    }

    public function test_fora_das_24_horas_e_sem_destino_nao_vira_cartao(): void
    {
        $t = $this->office();
        $c = $this->conversation($this->number($t));
        WhatsAppConversation::admin()->where('id', $c->id)->update(['lastInboundAt' => Carbon::now()->subHours(25)]);
        $this->assertStringContainsString('só vai modelo aprovado', $this->refusal($t['client'], 'enviar_whatsapp', ['conversaId' => $c->id, 'texto' => 'Oi']));
        $this->assertStringContainsString('Diga para quem enviar', $this->refusal($t['client'], 'enviar_whatsapp', ['texto' => 'Oi']));
        $this->assertStringContainsString('mais de um telefone', $this->refusal($t['client'], 'enviar_whatsapp', ['texto' => 'Oi', 'contatoId' => Contact::admin()->create([
            'tenantId' => $t['tenant']->id, 'kind' => 'PERSON', 'name' => 'Ana Lima', 'createdById' => $t['user']->id, 'phones' => [['type' => 'MOBILE', 'number' => '(11) 98765-4321'], ['type' => 'MOBILE', 'number' => '(11) 91234-5678']],
        ])->id]));
    }

    public function test_conversa_de_processo_em_segredo_fica_fora(): void
    {
        $t = $this->office();
        $c = $this->conversation($this->number($t), body: 'Sobre a guarda');
        $c->update(['matterId' => self::matter($t, ['judicialSecrecy' => true])->id]);

        $this->assertStringContainsString('segredo de justiça', $this->look($t['client'], 'ver_conversa', ['id' => $c->id])['erro']);
        $list = $this->look($t['client'], 'buscar_conversas', []);
        $this->assertSame([[], '1 de processo em segredo de justiça'], [$list['conversas'], $list['foraDaLista']]);
        $this->assertStringContainsString('segredo de justiça', $this->refusal($t['client'], 'editar_conversa', ['id' => $c->id, 'situacao' => 'concluida']));
        $this->assertStringContainsString('segredo de justiça', $this->refusal($t['client'], 'enviar_whatsapp', ['conversaId' => $c->id, 'texto' => 'Oi']));
    }

    public function test_quem_nao_atende_o_numero_nao_ve_nem_altera(): void
    {
        $t = $this->office();
        $c = $this->conversation($this->number($t, ['accessMode' => 'SELECTED']));
        $colleague = $this->addMember($t['tenant']->id, 'AUTONOMOUS_LAWYER');
        $this->assertSame('Ferramenta indisponível para esta pessoa.', $this->look($colleague['client'], 'ver_conversa', ['id' => $c->id])['erro']);
        $this->assertSame('Ana do WhatsApp', $this->look($t['client'], 'ver_conversa', ['id' => $c->id])['com']);
    }

    public function test_apagar_conversa_e_de_quem_coordena(): void
    {
        $t = $this->office();
        $c = $this->conversation($this->number($t));
        $colleague = $this->addMember($t['tenant']->id, 'AUTONOMOUS_LAWYER');
        $this->assertStringContainsString('Só administradores e coordenadores', $this->refusal($colleague['client'], 'apagar_conversa', ['id' => $c->id, 'acao' => 'limpar']));

        $p = $this->card($t['client'], 'apagar_conversa', ['id' => $c->id, 'acao' => 'limpar']);
        $this->assertTrue($p['card']['danger']);
        $this->assertSame('done', $this->answer($t['client'], $p)[0]['state']);
        $this->assertSame(0, WhatsAppMessage::admin()->where('conversationId', $c->id)->count());
        $this->assertTrue(WhatsAppConversation::admin()->where('id', $c->id)->exists());
    }
}
