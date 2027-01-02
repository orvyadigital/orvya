<?php

namespace Tests\Feature;

use App\Core\Context\Ctx;
use App\Core\Database\Db;
use App\Core\Jobs\JobHandle;
use App\Core\Services\SettingsService;
use App\Core\Services\StorageService;
use App\Core\Support\MemberRemoval;
use App\Models\Alert;
use App\Models\Contact;
use App\Models\Document;
use App\Models\Matter;
use App\Models\Membership;
use App\Models\MessageTemplate;
use App\Models\WhatsAppConnection;
use App\Models\WhatsAppConnectionAccess;
use App\Models\WhatsAppConversation;
use App\Models\WhatsAppMessage;
use App\Modules\WhatsApp\InboundService;
use App\Modules\WhatsApp\MediaService;
use App\Modules\WhatsApp\Numbers;
use App\Modules\WhatsApp\Transcriber;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

/** CRM › WhatsApp: recebimento, ordem dos eventos, acesso por número, envio, janela de 24 horas, vínculos e respostas rápidas. */
class WhatsAppConversasTest extends TestCase
{
    use WhatsAppFixtures;

    protected function setUp(): void
    {
        parent::setUp();
        $this->platform();
    }

    private function meta(string $wamid = 'wamid.enviada'): void
    {
        Http::fake(['graph.facebook.com/*' => Http::response(['contacts' => [['wa_id' => '5511987654321']], 'messages' => [['id' => $wamid]]])]);
    }

    private function contact(array $t, string $name, string $phone = '(11) 98765-4321'): Contact
    {
        return Contact::admin()->create(['tenantId' => $t['tenant']->id, 'name' => $name, 'kind' => 'PERSON', 'isClient' => true, 'createdById' => $t['user']->id, 'phones' => [['type' => 'MOBILE', 'number' => $phone]]]);
    }

    public function test_mensagem_encontra_o_contato_pelo_telefone_e_conta_como_nao_lida(): void
    {
        $t = $this->office();
        $contact = $this->contact($t, 'Ana Cliente');
        $c = $this->conversation($this->number($t));
        $this->assertSame($contact->id, $c->contactId);
        $t['client']->get('/whatsapp/summary')->assertOk()->assertJsonPath('unread', 1);
        $t['client']->get('/whatsapp/conversations')->assertOk()->assertJsonPath('items.0.name', 'Ana Cliente')->assertJsonPath('items.0.lastPreview', 'Bom dia');
        $t['client']->post("/whatsapp/conversations/{$c->id}/read")->assertSuccessful();
        $t['client']->get('/whatsapp/summary')->assertJsonPath('unread', 0);
    }

    public function test_dois_contatos_com_o_mesmo_telefone_quem_atende_escolhe(): void
    {
        $t = $this->office();
        $a = $this->contact($t, 'Ana');
        $this->contact($t, 'Bia');
        // Sem o nono dígito, como a Meta às vezes manda.
        $c = $this->conversation($this->number($t), '551187654321');
        $this->assertNull($c->contactId);
        $this->assertCount(2, $t['client']->get("/whatsapp/conversations/{$c->id}")->assertOk()->json('suggestions'));
        $t['client']->patch("/whatsapp/conversations/{$c->id}", ['contactId' => $a->id])->assertOk()->assertJsonPath('contact.name', 'Ana');
    }

    public function test_nome_da_agenda_do_celular_vale_mais_que_o_do_perfil(): void
    {
        $t = $this->office();
        $n = $this->number($t);
        $c = $this->conversation($n);
        $this->assertSame('Ana do WhatsApp', $c->profileName);
        $agenda = fn (string $action) => $this->deliver($n, 'smb_app_state_sync', ['state_sync' => [['type' => 'contact', 'action' => $action, 'contact' => ['full_name' => 'Ana Inventário', 'phone_number' => '5511987654321']]]]);
        $agenda('add');
        $this->conversation($n, body: 'Alguém aí?');
        $this->assertSame('Ana Inventário', $c->refresh()->profileName);

        // A conversa mantém o nome depois dos 30 dias em que ele fica guardado à espera de quem ainda não escreveu.
        $this->travel(40)->days();
        $this->conversation($n, body: 'E agora?');
        $this->assertSame('Ana Inventário', $c->refresh()->profileName);

        // Tirada da agenda, volta a valer o nome do perfil.
        $agenda('remove');
        $this->conversation($n, body: 'Obrigada');
        $this->assertSame('Ana do WhatsApp', $c->refresh()->profileName);
    }

    public function test_situacao_atrasada_nao_volta_atras_e_a_adiantada_espera_a_mensagem(): void
    {
        $t = $this->office();
        $n = $this->number($t);
        $c = $this->conversation($n);
        $this->meta('wamid.ordem');
        $id = $t['client']->post("/whatsapp/conversations/{$c->id}/messages", ['clientId' => 'tela-ordem', 'body' => 'Olá'])->assertSuccessful()->assertJsonPath('status', 'SENT')->json('id');
        $status = static fn (string $s, string $wamid = 'wamid.ordem') => ['statuses' => [['id' => $wamid, 'status' => $s, 'timestamp' => (string) time()]]];
        $this->deliver($n, 'messages', $status('read'));
        $this->deliver($n, 'messages', $status('delivered'));
        $this->assertSame('READ', WhatsAppMessage::admin()->findOrFail($id)->status);

        $this->expectException(\RuntimeException::class);
        $this->deliver($n, 'messages', $status('sent', 'wamid.ainda-nao-chegou'));
    }

    public function test_lista_traz_o_tipo_e_a_situacao_da_ultima_mensagem(): void
    {
        $t = $this->office();
        $n = $this->number($t);
        $c = $this->conversation($n);
        $last = static fn () => $t['client']->get('/whatsapp/conversations')->assertOk()->json('items.0.lastMessage');
        $this->assertSame(['IN', 'text', 'Bom dia', 'RECEIVED'], [$last()['direction'], $last()['type'], $last()['text'], $last()['status']]);

        $this->meta('wamid.lista');
        $id = $t['client']->post("/whatsapp/conversations/{$c->id}/messages", ['clientId' => 'tela-lista', 'body' => 'Olá'])->assertSuccessful()->json('id');
        $this->assertSame([$id, 'OUT', 'SENT'], [$last()['id'], $last()['direction'], $last()['status']]);
        $this->deliver($n, 'messages', ['statuses' => [['id' => 'wamid.lista', 'status' => 'read', 'timestamp' => (string) time()]]]);
        $this->assertSame('READ', $last()['status']);

        // Apagada: nem o texto nem o nome do arquivo saem na lista.
        WhatsAppMessage::admin()->where('id', $id)->update(['revokedAt' => Carbon::now()]);
        $this->assertSame(['revoked', null, 'Mensagem apagada'], [$last()['type'], $last()['text'], $last()['preview']]);
    }

    public function test_eco_do_celular_entra_na_conversa_e_nao_abre_a_janela(): void
    {
        $t = $this->office();
        $n = $this->number($t);
        $this->deliver($n, 'smb_message_echoes', ['message_echoes' => [['to' => '5511987654321'] + self::textMessage('551140000000', 'Falei pelo celular')]]);
        $c = WhatsAppConversation::admin()->where('connectionId', $n->id)->sole();
        $this->assertSame(['OUT', 'PHONE'], [self::lastMessage($c)->direction, self::lastMessage($c)->origin]);
        $this->assertNull($c->lastInboundAt);
        Http::fake();
        $t['client']->post("/whatsapp/conversations/{$c->id}/messages", ['clientId' => 'tela-janela', 'body' => 'Oi'])->assertStatus(422)->assertJsonPath('error.code', 'WHATSAPP_WINDOW_CLOSED');
        Http::assertNothingSent();
    }

    public function test_janela_fecha_24_horas_depois_da_ultima_mensagem_do_cliente(): void
    {
        $t = $this->office();
        $c = $this->conversation($this->number($t));
        WhatsAppConversation::admin()->where('id', $c->id)->update(['lastInboundAt' => Carbon::now()->subHours(24)->subMinute()]);
        Http::fake();
        $t['client']->get("/whatsapp/conversations/{$c->id}")->assertOk()->assertJsonPath('windowEndsAt', null);
        $t['client']->post("/whatsapp/conversations/{$c->id}/messages", ['clientId' => 'tela-24h0', 'body' => 'Oi'])->assertStatus(422);
        Http::assertNothingSent();
    }

    public function test_dois_cliques_enviam_uma_vez_e_quem_responde_assume(): void
    {
        $t = $this->office();
        $c = $this->conversation($this->number($t));
        $this->meta();
        $body = ['clientId' => 'tela-duplo', 'body' => 'Bom dia, Ana'];
        $first = $t['client']->post("/whatsapp/conversations/{$c->id}/messages", $body)->assertSuccessful()->json('id');
        $this->assertSame($first, $t['client']->post("/whatsapp/conversations/{$c->id}/messages", $body)->assertSuccessful()->json('id'));
        Http::assertSentCount(1);
        Http::assertSent(static fn (Request $r) => $r['to'] === '5511987654321' && $r['text']['body'] === 'Bom dia, Ana');
        $this->assertSame([$t['user']->id, 'HUMAN', 0], [$c->refresh()->assignedToId, $c->aiState, $c->unreadCount]);
    }

    public function test_sem_resposta_da_meta_fica_nao_confirmada_e_nao_repete(): void
    {
        $t = $this->office();
        $c = $this->conversation($this->number($t));
        [$calls, $error] = [0, ''];
        Http::fake(static function (Request $r, array $options) use (&$calls, &$error) {
            $calls++;

            return Http::failedConnection($error)($r, $options);
        });
        // O prazo que acaba sem resposta e a conexão que cai no meio não dizem se a mensagem saiu; a que nem abriu, sim.
        foreach ([
            'cURL error 28: Operation timed out after 20001 milliseconds with 0 bytes received' => 'UNCONFIRMED',
            'cURL error 52: Empty reply from server' => 'UNCONFIRMED',
            'cURL error 28: Connection timed out after 10001 milliseconds' => 'FAILED',
            'cURL error 7: Failed to connect to graph.facebook.com port 443' => 'FAILED',
        ] as $error => $status) {
            $calls = 0;
            $t['client']->post("/whatsapp/conversations/{$c->id}/messages", ['clientId' => 'tela-queda-'.self::uid(), 'body' => 'Oi'])->assertSuccessful()->assertJsonPath('status', $status);
            $this->assertSame(1, $calls, $error);
        }
    }

    public function test_recusa_que_chega_depois_reabre_a_conversa_e_avisa_quem_escreveu(): void
    {
        $t = $this->office();
        $this->addMember($t['tenant']->id, 'AUTONOMOUS_LAWYER');
        $n = $this->number($t);
        $c = $this->conversation($n);
        $this->meta('wamid.recusada');
        $close = static fn () => $t['client']->patch("/whatsapp/conversations/{$c->id}", ['status' => 'CLOSED'])->assertOk();
        $refuse = fn (int $at) => $this->deliver($n, 'messages', ['statuses' => [['id' => 'wamid.recusada', 'status' => 'failed', 'timestamp' => (string) $at, 'errors' => [['code' => 131026]]]]]);
        $alerts = static fn () => Alert::admin()->where('link', '/app/crm/conversas/'.$c->id)->where('title', 'like', 'A mensagem para % não saiu')->get()->map(static fn ($a) => [$a->userId, $a->body])->all();
        $t['client']->post("/whatsapp/conversations/{$c->id}/messages", ['clientId' => 'tela-recusada', 'body' => 'Até logo'])->assertSuccessful()->assertJsonPath('status', 'SENT');
        $close();
        $refuse(time());
        $this->assertSame('OPEN', $c->refresh()->status);
        $this->assertSame([[$t['user']->id, 'Este número não recebe mensagens pelo WhatsApp. Confira se está certo.']], $alerts());

        // A mesma recusa, repetida pela Meta, não reabre a conversa que a pessoa já resolveu.
        $close();
        $refuse(time() + 1);
        $this->assertSame('CLOSED', $c->refresh()->status);
        $this->assertCount(1, $alerts());
    }

    public function test_acesso_por_numero_e_isolamento_entre_escritorios(): void
    {
        $t = $this->office();
        $n = $this->number($t, ['accessMode' => 'SELECTED']);
        $c = $this->conversation($n);
        $member = $this->addMember($t['tenant']->id, 'AUTONOMOUS_LAWYER');
        $member['client']->get('/whatsapp/summary')->assertOk()->assertJsonPath('connections', []);
        foreach (['', '/messages'] as $path) {
            $member['client']->get("/whatsapp/conversations/{$c->id}$path")->assertStatus(404);
        }
        $t['client']->patch("/whatsapp/conversations/{$c->id}", ['assignedToId' => $member['user']->id])->assertStatus(422);

        WhatsAppConnectionAccess::admin()->create(['tenantId' => $t['tenant']->id, 'connectionId' => $n->id, 'userId' => $member['user']->id]);
        $member['client']->get("/whatsapp/conversations/{$c->id}/messages")->assertOk()->assertJsonPath('items.0.body', 'Bom dia');

        $other = $this->office();
        $this->number($other);
        $other['client']->get("/whatsapp/conversations/{$c->id}")->assertStatus(404);
        $other['client']->post("/whatsapp/conversations/{$c->id}/messages", ['clientId' => 'tela-alheia', 'body' => 'Oi'])->assertStatus(404);
        $this->assertSame([], $other['client']->get('/whatsapp/conversations')->assertOk()->json('items'));
    }

    public function test_mesclar_contatos_leva_as_conversas(): void
    {
        $t = $this->office();
        $keep = $this->contact($t, 'Ana Souza', '(11) 91111-1111');
        $gone = $this->contact($t, 'Ana S.');
        $c = $this->conversation($this->number($t));
        $this->assertSame($gone->id, $c->contactId);
        $t['client']->post('/contacts/merge', ['keepId' => $keep->id, 'mergeIds' => [$gone->id], 'fieldChoices' => (object) []])->assertSuccessful();
        $this->assertSame($keep->id, $c->refresh()->contactId);
    }

    public function test_mensagem_apagada_pelo_cliente_some_da_tela(): void
    {
        $t = $this->office();
        $n = $this->number($t);
        $c = $this->conversation($n, body: 'Mandei errado');
        $m = self::lastMessage($c);
        $key = app(StorageService::class)->key($t['tenant']->id, 'whatsapp/'.$c->id, 'foto.jpg');
        app(StorageService::class)->put($key, 'conteudo-da-foto', 'image/jpeg');
        $m->update(['type' => 'image', 'mediaKey' => $key, 'mediaMime' => 'image/jpeg', 'mediaSize' => 16, 'mediaStatus' => 'READY']);
        $t['client']->get("/whatsapp/messages/{$m->id}/media")->assertOk();
        $this->deliver($n, 'messages', ['messages' => [['from' => '5511987654321', 'id' => 'wamid.'.self::uid(8), 'timestamp' => (string) time(), 'type' => 'revoke', 'revoke' => ['original_message_id' => $m->wamid]]]]);
        $t['client']->get("/whatsapp/conversations/{$c->id}/messages")->assertOk()->assertJsonCount(1, 'items')->assertJsonPath('items.0.revoked', true)->assertJsonPath('items.0.body', null);
        $t['client']->get("/whatsapp/messages/{$m->id}/media")->assertStatus(404);
    }

    public function test_previa_da_conversa_acompanha_a_ultima_mensagem_editada_ou_apagada(): void
    {
        $t = $this->office();
        $n = $this->number($t);
        $c = $this->conversation($n, body: 'Primeira');
        $first = self::lastMessage($c)->wamid;
        $this->conversation($n, body: 'A senha é X');
        $last = self::lastMessage($c)->wamid;
        $change = fn (string $type, string $wamid, array $extra = []) => $this->deliver($n, 'messages', ['messages' => [['from' => '5511987654321', 'id' => 'wamid.'.self::uid(8), 'timestamp' => (string) time(), 'type' => $type, $type => ['original_message_id' => $wamid] + $extra]]]);
        $preview = static fn () => $t['client']->get('/whatsapp/conversations')->assertOk()->json('items.0.lastPreview');
        $change('edit', $last, ['message' => ['type' => 'text', 'text' => ['body' => 'A senha é Y']]]);
        $this->assertSame('A senha é Y', $preview());
        // Apagar uma mensagem anterior não mexe na prévia.
        $change('revoke', $first);
        $this->assertSame('A senha é Y', $preview());
        $change('revoke', $last);
        $this->assertSame('Mensagem apagada', $preview());
    }

    public function test_mudanca_que_chega_antes_da_mensagem_espera_por_ela(): void
    {
        $t = $this->office();
        $n = $this->number($t);
        $wamid = 'wamid.'.self::uid(8);
        $at = time();
        $change = static fn (string $type, array $data, int $when) => ['messages' => [['from' => '5511987654321', 'id' => 'wamid.'.self::uid(8), 'timestamp' => (string) $when, 'type' => $type, $type => $data]]];
        $edit = static fn (string $body, int $when) => $change('edit', ['original_message_id' => $wamid, 'message' => ['type' => 'text', 'text' => ['body' => $body]]], $when);
        $early = $edit('Primeira correção', $at - 20);
        try {
            $this->deliver($n, 'messages', $early);
            $this->fail('Deveria esperar pela mensagem.');
        } catch (\RuntimeException) {
            // Volta à fila.
        }
        $this->deliver($n, 'messages', ['messages' => [self::textMessage('5511987654321', 'Mensagem', $wamid, Carbon::createFromTimestamp($at - 30))]]);
        $this->deliver($n, 'messages', $edit('Segunda correção', $at - 10));

        // A que esperava é retomada depois da mais nova e não a desfaz; a reação entra.
        $inbound = app(InboundService::class);
        Ctx::runAsTenant($n->tenantId, static fn () => $inbound->handle($n, 'messages', $early, false));
        Ctx::runAsTenant($n->tenantId, static fn () => $inbound->handle($n, 'messages', $change('reaction', ['message_id' => $wamid, 'emoji' => '👍'], $at), false));
        $m = WhatsAppMessage::admin()->where('wamid', $wamid)->sole();
        $this->assertSame(['Segunda correção', ['in' => '👍']], [$m->body, (array) $m->reactions]);

        // Na última tentativa, a mudança de uma mensagem que o Orvya nunca teve é deixada de lado.
        $this->deliver($n, 'messages', $change('revoke', ['original_message_id' => 'wamid.antiga'], $at), 2);
    }

    public function test_fixo_e_celular_com_o_mesmo_final_sao_conversas_diferentes(): void
    {
        $this->assertSame(Numbers::key('5531987654321'), Numbers::key('553187654321'), 'celular com e sem o nono dígito');
        $this->assertSame(['553187654321', '5531987654321'], Numbers::variants('5531987654321'));
        $this->assertSame(['551132654321'], Numbers::variants('551132654321'));
        $this->assertSame(['5511932654321'], Numbers::variants('5511932654321'));

        $t = $this->office();
        $n = $this->number($t);
        $this->assertNotSame($this->conversation($n, '5511932654321')->id, $this->conversation($n, '551132654321')->id);
        $this->assertSame($this->conversation($n, '553187654321')->id, WhatsAppConversation::admin()->where('connectionId', $n->id)->whereIn('waId', Numbers::variants('5531987654321'))->sole()->id);
    }

    // ---------------------------------------------------------------- respostas rápidas

    public function test_resposta_rapida_atalho_unico_e_quem_edita(): void
    {
        $t = $this->office();
        $this->number($t);
        $member = $this->addMember($t['tenant']->id, 'AUTONOMOUS_LAWYER');
        $id = $member['client']->post('/quick-replies', ['shortcut' => 'bomdia', 'body' => 'Bom dia, {{cliente.nome}}'])->assertOk()->assertJsonPath('canEdit', true)->json('id');
        $t['client']->post('/quick-replies', ['shortcut' => 'BomDia', 'body' => 'Outra'])->assertStatus(422);
        $t['client']->post('/quick-replies', ['shortcut' => 'com espaço', 'body' => 'Outra'])->assertStatus(422);

        $other = $this->addMember($t['tenant']->id, 'AUTONOMOUS_LAWYER');
        $other['client']->get('/quick-replies')->assertOk()->assertJsonPath('0.canEdit', false);
        $other['client']->post("/quick-replies/$id", ['shortcut' => 'bomdia', 'body' => 'Mudei'])->assertStatus(403);
        $other['client']->del("/quick-replies/$id")->assertStatus(403);
        $t['client']->post("/quick-replies/$id", ['shortcut' => 'ola', 'body' => 'Olá'])->assertOk()->assertJsonPath('shortcut', 'ola');
        $member['client']->del("/quick-replies/$id")->assertStatus(204);
    }

    public function test_quem_nao_atende_nenhum_numero_nao_usa_respostas_rapidas(): void
    {
        $t = $this->office();
        $this->number($t, ['accessMode' => 'SELECTED']);
        $this->addMember($t['tenant']->id, 'AUTONOMOUS_LAWYER')['client']->get('/quick-replies')->assertStatus(403);
    }

    public function test_salvar_pela_tela_antiga_nao_apaga_o_atalho(): void
    {
        $t = $this->office();
        $this->number($t);
        $id = $t['client']->post('/quick-replies', ['shortcut' => 'endereco', 'body' => 'Rua A'])->assertOk()->json('id');
        $t['client']->put("/message-templates/$id", ['kind' => 'QUICK', 'name' => 'Endereço', 'subject' => null, 'body' => 'Rua B'])->assertOk();
        $row = MessageTemplate::admin()->findOrFail($id);
        $this->assertSame(['endereco', 'Endereço', 'Rua B'], [$row->shortcut, $row->name, $row->body]);
    }

    public function test_preenche_a_resposta_com_o_contato_ou_so_com_o_nome_do_perfil(): void
    {
        $t = $this->office();
        $n = $this->number($t);
        $c = $this->conversation($n);
        $this->assertStringContainsString('Ana do WhatsApp', (string) $t['client']->post("/whatsapp/conversations/{$c->id}/fill", ['body' => 'Olá, {{cliente.nome}}'])->assertSuccessful()->json('body'));
    }

    public function test_resposta_rapida_com_texto_e_audio_sai_em_duas_mensagens_uma_vez(): void
    {
        $t = $this->office();
        $c = $this->conversation($this->number($t));
        $key = app(StorageService::class)->key($t['tenant']->id, 'quick-replies', 'saudacao.mp3');
        app(StorageService::class)->put($key, "\xFF\xFB\x90\x64".str_repeat("\0", 412), 'audio/mpeg');
        $reply = MessageTemplate::admin()->create(['tenantId' => $t['tenant']->id, 'kind' => 'QUICK', 'name' => 'saudacao', 'shortcut' => 'saudacao', 'body' => 'Olá!', 'createdById' => $t['user']->id, 'attachment' => ['key' => $key, 'name' => 'saudacao.mp3', 'mime' => 'audio/mpeg', 'type' => 'audio', 'size' => 416]]);
        Http::fake(['*/media*' => Http::response(['id' => '999']), '*/messages*' => Http::sequence()->push(['messages' => [['id' => 'wamid.texto']]])->push(['messages' => [['id' => 'wamid.audio']]])]);
        $body = ['clientId' => 'tela-saudacao', 'body' => 'Olá!', 'quickReplyId' => $reply->id, 'replyToId' => self::lastMessage($c)->id];
        $send = static fn () => $t['client']->post("/whatsapp/conversations/{$c->id}/messages", $body)->assertSuccessful()->assertJsonPath('type', 'audio')->json('id');
        $this->assertSame($send(), $send());
        $sent = WhatsAppMessage::admin()->where('conversationId', $c->id)->where('direction', 'OUT')->orderBy('seq')->get();
        $this->assertSame([['text', 'Olá!', true], ['audio', null, false]], $sent->map(static fn (WhatsAppMessage $m) => [$m->type, $m->body, $m->replyToWamid !== null])->all());
    }

    public function test_desconectado_guarda_as_conversas_mas_nao_envia(): void
    {
        $t = $this->office();
        $n = $this->number($t);
        $c = $this->conversation($n);
        WhatsAppConnection::admin()->where('id', $n->id)->update(['status' => 'DISCONNECTED']);
        $t['client']->get("/whatsapp/conversations/{$c->id}/messages")->assertOk()->assertJsonCount(1, 'items');
        $t['client']->post("/whatsapp/conversations/{$c->id}/messages", ['clientId' => 'tela-fora0', 'body' => 'Oi'])->assertStatus(409)->assertJsonPath('error.code', 'WHATSAPP_RECONNECT_REQUIRED');
    }

    public function test_quem_deixou_de_atender_nao_segura_o_aviso_e_quem_sai_libera_as_conversas(): void
    {
        $t = $this->office();
        $member = $this->addMember($t['tenant']->id, 'AUTONOMOUS_LAWYER');
        $n = $this->number($t, ['accessMode' => 'SELECTED']);
        $c = $this->conversation($n);
        $c->update(['assignedToId' => $member['user']->id, 'unreadCount' => 0]);
        Alert::admin()->where('tenantId', $t['tenant']->id)->delete();
        $this->deliver($n, 'messages', ['messages' => [self::textMessage('5511987654321', 'Alguém aí?')]]);
        $this->assertSame([$t['user']->id], Alert::admin()->where('link', '/app/crm/conversas/'.$c->id)->pluck('userId')->all());

        $access = ['tenantId' => $t['tenant']->id, 'connectionId' => $n->id, 'userId' => $member['user']->id];
        WhatsAppConnectionAccess::admin()->create($access);
        $membership = Membership::admin()->where('tenantId', $t['tenant']->id)->where('userId', $member['user']->id)->firstOrFail();
        Db::adminTx(static fn () => MemberRemoval::removeOfficeMembership($t['tenant']->id, $membership->id));
        $this->assertNull($c->refresh()->assignedToId);
        $this->assertFalse(WhatsAppConnectionAccess::admin()->where($access)->exists());
    }

    public function test_so_quem_ve_o_processo_sigiloso_tira_o_vinculo(): void
    {
        $t = $this->office();
        $c = $this->conversation($this->number($t));
        $member = $this->addMember($t['tenant']->id, 'AUTONOMOUS_LAWYER');
        $matter = Matter::admin()->create(['tenantId' => $t['tenant']->id, 'type' => 'CASE', 'title' => 'Sigiloso', 'judicialSecrecy' => true, 'visibility' => 'PRIVATE', 'responsibleId' => $t['user']->id, 'createdById' => $t['user']->id]);
        $c->update(['matterId' => $matter->id]);
        $member['client']->patch("/whatsapp/conversations/{$c->id}", ['matterId' => null])->assertStatus(403);
        $this->assertSame($matter->id, $c->refresh()->matterId);
        $t['client']->patch("/whatsapp/conversations/{$c->id}", ['matterId' => null])->assertOk()->assertJsonPath('matter', null);
    }

    public function test_armazenamento_fora_do_ar_na_ultima_tentativa_deixa_tentar_de_novo(): void
    {
        $t = $this->office();
        $c = $this->conversation($this->number($t));
        $m = self::lastMessage($c);
        $m->update(['type' => 'document', 'mediaId' => '123', 'mediaStatus' => 'PENDING']);
        Http::fake(['*' => Http::response(['url' => 'https://lookaside.fbsbx.com/arquivo', 'mime_type' => 'application/pdf'])]);
        $this->app->instance(StorageService::class, new class(app(SettingsService::class)) extends StorageService
        {
            public function put(string $key, string $body, string $contentType = 'application/octet-stream', ?array $to = null): array
            {
                throw new \RuntimeException('armazenamento fora do ar');
            }
        });
        $download = static fn (int $attempt) => Ctx::runAsTenant($t['tenant']->id, static fn () => app(MediaService::class)->download($m->id, new JobHandle('t', MediaService::JOB, [], $attempt, 5)));
        try {
            $download(0);
            $this->fail('A primeira falha volta para a fila.');
        } catch (\RuntimeException) {
            $this->assertSame('PENDING', $m->refresh()->mediaStatus);
        }
        $download(4);
        $this->assertSame('FAILED', $m->refresh()->mediaStatus);
    }

    public function test_audio_que_o_armazenamento_nao_entrega_deixa_pedir_a_transcricao_de_novo(): void
    {
        $this->platform(transcriptionKey: 'sk-teste-abcd');
        $t = $this->office();
        $m = self::lastMessage($this->conversation($this->number($t)));
        $m->update(['type' => 'voice', 'mediaKey' => 'voz.ogg', 'mediaMime' => 'audio/ogg', 'mediaStatus' => 'READY', 'transcriptStatus' => 'PENDING']);
        $this->app->instance(StorageService::class, new class(app(SettingsService::class)) extends StorageService
        {
            public function getBuffer(string $key, ?array $from = null): string
            {
                throw new \LogicException('armazenamento fora do ar');
            }
        });
        Http::fake();
        $run = static fn (int $attempt) => Ctx::runAsTenant($t['tenant']->id, static fn () => app(Transcriber::class)->run($m->id, new JobHandle('t', Transcriber::JOB, [], $attempt, 3)));
        try {
            $run(0);
            $this->fail('A primeira falha volta para a fila.');
        } catch (\RuntimeException) {
            $this->assertSame('PENDING', $m->refresh()->transcriptStatus);
        }
        $run(2);
        $this->assertSame('FAILED', $m->refresh()->transcriptStatus);
        Http::assertNothingSent();
    }

    public function test_evento_retomado_avisa_uma_vez_da_mensagem_que_ja_estava_gravada(): void
    {
        $t = $this->office();
        $n = $this->number($t);
        $c = $this->conversation($n);
        $wamid = self::lastMessage($c)->wamid;
        $alerts = static fn () => Alert::admin()->where('link', '/app/crm/conversas/'.$c->id)->count();
        // O processo caiu entre gravar a mensagem e avisar.
        Alert::admin()->where('tenantId', $t['tenant']->id)->delete();
        foreach (['primeira', 'segunda'] as $n2) {
            $this->deliver($n, 'messages', ['messages' => [self::textMessage('5511987654321', $n2, $wamid)]]);
            $this->assertSame(1, $alerts());
        }
        $this->assertSame(1, $c->refresh()->unreadCount);
    }

    // ---------------------------------------------------------------- reações e encaminhamento

    public function test_reage_troca_e_tira_a_reacao_sem_contar_como_resposta(): void
    {
        $t = $this->office();
        $n = $this->number($t);
        $c = $this->conversation($n);
        $m = self::lastMessage($c);
        $this->deliver($n, 'messages', ['messages' => [['from' => '5511987654321', 'id' => 'wamid.'.self::uid(8), 'timestamp' => (string) time(), 'type' => 'reaction', 'reaction' => ['message_id' => $m->wamid, 'emoji' => '😂']]]]);
        $this->meta('wamid.reacao');
        $react = static fn (string $emoji) => $t['client']->post("/whatsapp/messages/{$m->id}/reaction", ['emoji' => $emoji]);
        $react('👍')->assertOk()->assertJsonPath('reactions', ['in' => '😂', 'out' => '👍']);
        Http::assertSent(static fn (Request $r) => $r['type'] === 'reaction' && $r['reaction'] === ['message_id' => $m->wamid, 'emoji' => '👍']);
        $this->assertSame([null, 1, 1], [$c->refresh()->assignedToId, $c->unreadCount, WhatsAppMessage::admin()->where('conversationId', $c->id)->count()]);

        // A situação da reação não é de uma mensagem; a recusa a tira da tela.
        $status = static fn (string $s) => ['statuses' => [['id' => 'wamid.reacao', 'status' => $s, 'timestamp' => (string) time()]]];
        $this->deliver($n, 'messages', $status('sent'));
        $this->assertSame('👍', ((array) $m->refresh()->reactions)['out']);
        $this->deliver($n, 'messages', $status('failed'));
        $this->assertSame(['in' => '😂'], (array) $m->refresh()->reactions);

        $react('❤️')->assertOk();
        $react('')->assertOk()->assertJsonPath('reactions', ['in' => '😂']);
        foreach (['ok', '1', '<b>'] as $wrong) {
            $react($wrong)->assertStatus(422);
        }
        $m->update(['sentAt' => Carbon::now()->subDays(31)]);
        $react('👍')->assertStatus(422)->assertJsonPath('error.code', 'WHATSAPP_REACTION_UNAVAILABLE');
    }

    public function test_encaminha_para_outra_conversa_uma_vez_e_so_o_que_a_pessoa_ve(): void
    {
        $t = $this->office();
        $n = $this->number($t);
        $from = $this->conversation($n, body: 'Segue o endereço');
        $to = $this->conversation($n, '5511912345678');
        $m = self::lastMessage($from);
        $this->meta('wamid.encaminhada');
        $body = ['clientId' => 'tela-encaminha', 'messageId' => $m->id];
        $id = $t['client']->post("/whatsapp/conversations/{$to->id}/forward", $body)->assertOk()
            ->assertJsonPath('body', 'Segue o endereço')->assertJsonPath('payload.forwarded', true)->json('id');
        $this->assertSame($id, $t['client']->post("/whatsapp/conversations/{$to->id}/forward", $body)->assertOk()->json('id'));
        Http::assertSentCount(1);
        Http::assertSent(static fn (Request $r) => $r['to'] === '5511912345678' && $r['text']['body'] === 'Segue o endereço');

        // Mensagem de um número que a pessoa não atende.
        $other = $this->conversation($this->number($t, ['accessMode' => 'SELECTED']), '5511955554444', 'Reservado');
        $member = $this->addMember($t['tenant']->id, 'AUTONOMOUS_LAWYER');
        $member['client']->post("/whatsapp/conversations/{$to->id}/forward", ['clientId' => 'tela-alheia1', 'messageId' => self::lastMessage($other)->id])->assertStatus(404);

        $m->update(['revokedAt' => Carbon::now()]);
        $t['client']->post("/whatsapp/conversations/{$to->id}/forward", ['clientId' => 'tela-apagada', 'messageId' => $m->id])->assertStatus(422);
        $to->update(['lastInboundAt' => Carbon::now()->subHours(25)]);
        $t['client']->post("/whatsapp/conversations/{$to->id}/forward", ['clientId' => 'tela-fechada', 'messageId' => $id])->assertStatus(422)->assertJsonPath('error.code', 'WHATSAPP_WINDOW_CLOSED');
        Http::assertSentCount(1);
    }

    public function test_encaminha_a_foto_com_a_legenda(): void
    {
        $t = $this->office();
        $n = $this->number($t);
        $from = $this->conversation($n);
        $to = $this->conversation($n, '5511912345678');
        $key = app(StorageService::class)->key($t['tenant']->id, 'whatsapp/'.$from->id, 'foto.jpg');
        app(StorageService::class)->put($key, 'conteudo-da-foto', 'image/jpeg');
        self::lastMessage($from)->update(['type' => 'image', 'body' => 'O documento', 'mediaKey' => $key, 'mediaMime' => 'image/jpeg', 'mediaSize' => 16, 'mediaStatus' => 'READY']);
        Http::fake(['*/media*' => Http::response(['id' => '777']), '*/messages*' => Http::response(['messages' => [['id' => 'wamid.foto']]])]);
        $id = $t['client']->post("/whatsapp/conversations/{$to->id}/forward", ['clientId' => 'tela-comfoto', 'messageId' => self::lastMessage($from)->id])->assertOk()->assertJsonPath('media.status', 'READY')->json('id');
        Http::assertSent(static fn (Request $r) => str_contains($r->url(), '/messages') && $r['image'] === ['id' => '777', 'caption' => 'O documento']);
        // Cópia própria: apagar uma conversa não tira a foto da outra.
        $this->assertNotSame($key, WhatsAppMessage::admin()->findOrFail($id)->mediaKey);
    }

    public function test_a_recusada_sai_de_novo_uma_vez_com_a_citacao_e_a_sem_confirmacao_nao(): void
    {
        $t = $this->office();
        $c = $this->conversation($this->number($t), body: 'Qual o endereço?');
        $asked = self::lastMessage($c);
        Http::fake(['*/messages*' => Http::sequence()->push(['messages' => [['id' => 'wamid.primeira']]])->push(['messages' => [['id' => 'wamid.segunda']]])]);
        $id = $t['client']->post("/whatsapp/conversations/{$c->id}/messages", ['clientId' => 'tela-endereco', 'body' => 'Rua A, 10', 'replyToId' => $asked->id])->assertOk()->json('id');
        $again = static fn () => $t['client']->post("/whatsapp/conversations/{$c->id}/forward", ['clientId' => "again-$id", 'messageId' => $id, 'again' => true]);
        $m = WhatsAppMessage::admin()->findOrFail($id);
        foreach (['SENT', 'UNCONFIRMED'] as $status) {
            $m->update(['status' => $status]);
            $again()->assertStatus(422)->assertJsonPath('error.code', 'WHATSAPP_RESEND_UNAVAILABLE');
        }

        $m->update(['status' => 'FAILED']);
        $new = $again()->assertOk()->assertJsonPath('status', 'SENT')->assertJsonPath('body', 'Rua A, 10')->assertJsonPath('payload', null)->assertJsonPath('replyTo.id', $asked->id)->json('id');
        $this->assertNotSame($id, $new);
        // Outro clique, outra aba ou outra pessoa: o mesmo envio.
        $this->assertSame($new, $again()->assertOk()->json('id'));
        Http::assertSentCount(2);
    }

    public function test_resposta_traz_o_tipo_a_legenda_e_a_foto_da_mensagem_citada(): void
    {
        $t = $this->office();
        $n = $this->number($t);
        $c = $this->conversation($n);
        $quoted = self::lastMessage($c);
        $quoted->update(['type' => 'image', 'body' => 'O recibo', 'mediaStatus' => 'READY']);
        $this->deliver($n, 'messages', ['messages' => [self::textMessage('5511987654321', 'Recebeu?', extra: ['context' => ['id' => $quoted->wamid]])]]);
        $read = static fn () => $t['client']->get("/whatsapp/conversations/{$c->id}/messages")->assertOk();
        // `preview` continua igual para os aplicativos instalados.
        $read()->assertJsonPath('items.1.replyTo', ['id' => $quoted->id, 'direction' => 'IN', 'preview' => 'Foto: O recibo', 'type' => 'image', 'text' => 'O recibo', 'mediaName' => null, 'mediaReady' => true]);

        $quoted->update(['revokedAt' => Carbon::now()]);
        $read()->assertJsonPath('items.1.replyTo.type', 'revoked')->assertJsonPath('items.1.replyTo.text', null)->assertJsonPath('items.1.replyTo.mediaReady', false);
    }

    public function test_midia_do_historico_encontra_a_mensagem_em_qualquer_ordem(): void
    {
        $t = $this->office();
        $n = $this->number($t);
        $at = (string) Carbon::now()->subDay()->getTimestamp();
        $image = static fn (string $wamid, string $mediaId, array $who) => $who + ['id' => $wamid, 'timestamp' => $at, 'type' => 'image', 'image' => ['id' => $mediaId, 'mime_type' => 'image/jpeg', 'caption' => 'O recibo']];
        $old = static fn (string $wamid, string $from) => ['from' => $from, 'id' => $wamid, 'timestamp' => $at, 'type' => 'media_placeholder', 'history_context' => ['status' => 'READ']];
        // A do cliente e a do escritório chegam antes das mensagens; a terceira, depois.
        $this->deliver($n, 'history', ['messages' => [$image('wamid.cliente', '101', ['from' => '5511987654321'])]]);
        $this->deliver($n, 'history', ['message_echoes' => [$image('wamid.escritorio', '102', ['from' => '551140000000', 'to' => '5511987654321'])]]);
        $this->assertSame(0, WhatsAppConversation::admin()->where('connectionId', $n->id)->count());
        $this->deliver($n, 'history', ['history' => [['metadata' => ['phase' => 0, 'chunk_order' => 1, 'progress' => 100], 'threads' => [['id' => '5511987654321', 'messages' => [
            $old('wamid.cliente', '5511987654321'), $old('wamid.escritorio', '551140000000'), $old('wamid.depois', '5511987654321'), $old('wamid.antiga', '5511987654321'),
        ]]]]]]);
        $this->deliver($n, 'history', ['messages' => [$image('wamid.depois', '103', ['from' => '5511987654321'])]]);

        $row = static fn (string $wamid) => WhatsAppMessage::admin()->where('tenantId', $t['tenant']->id)->where('wamid', $wamid)->sole();
        foreach (['cliente' => ['101', 'IN'], 'escritorio' => ['102', 'OUT'], 'depois' => ['103', 'IN']] as $wamid => [$mediaId, $direction]) {
            $m = $row("wamid.$wamid");
            $this->assertSame([$mediaId, $direction, 'image', 'O recibo', true], [$m->mediaId, $m->direction, $m->type, $m->body, $m->isHistory]);
            $this->assertNotSame('EXPIRED', $m->mediaStatus);
        }
        $this->assertSame(['media', 'EXPIRED', null], [$row('wamid.antiga')->type, $row('wamid.antiga')->mediaStatus, $row('wamid.antiga')->mediaId]);
        $this->assertNull(WhatsAppConversation::admin()->where('connectionId', $n->id)->sole()->lastInboundAt);
    }

    public function test_envia_um_documento_do_orvya_uma_vez_e_so_o_que_a_pessoa_ve(): void
    {
        $t = $this->office();
        $c = $this->conversation($this->number($t));
        $key = app(StorageService::class)->key($t['tenant']->id, 'documents', 'procuracao.pdf');
        app(StorageService::class)->put($key, "%PDF-1.4\n%%EOF", 'application/pdf');
        $matter = Matter::admin()->create(['tenantId' => $t['tenant']->id, 'type' => 'CASE', 'title' => 'Sigiloso', 'judicialSecrecy' => true, 'visibility' => 'PRIVATE', 'responsibleId' => $t['user']->id, 'createdById' => $t['user']->id]);
        $document = static fn (array $extra) => Document::admin()->create($extra + ['tenantId' => $t['tenant']->id, 'kind' => 'FILE', 'description' => 'Procuração', 'matterId' => $matter->id, 'responsibleId' => $t['user']->id, 'createdById' => $t['user']->id]);
        $file = $document(['storageKey' => $key, 'fileName' => 'procuracao.pdf', 'mimeType' => 'application/pdf', 'sizeBytes' => 14]);
        $link = $document(['kind' => 'LINK', 'url' => 'https://exemplo.com.br/doc']);
        Http::fake(['*/media*' => Http::response(['id' => '888']), '*/messages*' => Http::response(['messages' => [['id' => 'wamid.documento']]])]);
        $url = "/whatsapp/conversations/{$c->id}/document";

        // Quem não vê o processo em segredo não envia o documento dele.
        $member = $this->addMember($t['tenant']->id, 'AUTONOMOUS_LAWYER');
        $member['client']->post($url, ['clientId' => 'tela-alheio1', 'documentId' => $file->id])->assertStatus(404);
        $t['client']->post($url, ['clientId' => 'tela-dolink1', 'documentId' => $link->id])->assertStatus(422);
        Http::assertNothingSent();

        $body = ['clientId' => 'tela-documento', 'documentId' => $file->id, 'body' => 'Segue a procuração'];
        $id = $t['client']->post($url, $body)->assertOk()->assertJsonPath('type', 'document')->assertJsonPath('media.name', 'procuracao.pdf')->json('id');
        $this->assertSame($id, $t['client']->post($url, $body)->assertOk()->json('id'));
        Http::assertSentCount(2);
        Http::assertSent(static fn (Request $r) => str_contains($r->url(), '/messages') && $r['document'] === ['id' => '888', 'caption' => 'Segue a procuração', 'filename' => 'procuracao.pdf']);
        // Cópia própria: apagar a conversa não tira o arquivo do documento.
        $this->assertNotSame($key, WhatsAppMessage::admin()->findOrFail($id)->mediaKey);
    }
}
