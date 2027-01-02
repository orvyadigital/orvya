<?php

namespace Tests\Feature;

use App\Models\Alert;
use App\Models\Team;
use App\Models\TeamMember;
use App\Models\WhatsAppConversation;
use App\Models\WhatsAppConversationEvent;
use App\Models\WhatsAppMessage;
use App\Modules\WhatsApp\ConversationLog;
use App\Modules\WhatsApp\ConversationSnooze;
use Illuminate\Support\Carbon;
use Tests\TestCase;

/** Caixa de entrada: notas internas, adiar, prioridade, caixas da equipe e ordem da lista. */
class WhatsAppCaixaTest extends TestCase
{
    use WhatsAppFixtures;

    protected function setUp(): void
    {
        parent::setUp();
        $this->platform();
    }

    /** @return list<string> */
    private static function ids(array $t, string $query = ''): array
    {
        return array_column($t['client']->get('/whatsapp/conversations'.$query)->assertOk()->json('items'), 'id');
    }

    public function test_a_nota_fica_so_no_orvya(): void
    {
        $t = $this->office();
        $c = $this->conversation($this->number($t));
        $before = $c->refresh()->only(['lastPreview', 'lastDirection', 'unreadCount', 'assignedToId']);
        $note = $t['client']->post("/whatsapp/conversations/{$c->id}/notes", ['body' => 'Ligar antes do prazo'])->assertOk()
            ->assertJsonPath('type', 'NOTE')->assertJsonPath('canDelete', true)->json('id');
        // Nem mensagem, nem resposta: a prévia, as não lidas e o responsável seguem iguais.
        $this->assertSame(1, WhatsAppMessage::admin()->where('conversationId', $c->id)->count());
        $this->assertSame($before, $c->refresh()->only(array_keys($before)));
        $this->assertSame(['Bom dia'], array_column($t['client']->get("/whatsapp/conversations/{$c->id}/messages")->json('items'), 'body'));
        $this->assertSame('Ligar antes do prazo', $t['client']->get("/whatsapp/conversations/{$c->id}")->json('lastNote.body'));
        $t['client']->del("/whatsapp/notes/$note")->assertStatus(204);
        $this->assertSame([], $t['client']->get("/whatsapp/conversations/{$c->id}/events")->json('items'));
    }

    public function test_a_mencao_avisa_e_entra_na_caixa_da_pessoa(): void
    {
        $t = $this->office();
        $c = $this->conversation($this->number($t));
        $other = $this->office();
        $this->assertSame([], self::ids($t, '?box=MENTIONS'));
        // Quem é de outro escritório não entra na menção.
        $t['client']->post("/whatsapp/conversations/{$c->id}/notes", ['body' => 'Veja isto', 'mentionIds' => [$t['user']->id, $other['user']->id]])->assertOk()
            ->assertJsonCount(1, 'mentions')->assertJsonPath('mentions.0.id', $t['user']->id);
        $this->assertSame([$c->id], self::ids($t, '?box=MENTIONS'));
        $this->assertSame(1, $t['client']->get('/whatsapp/summary')->json('boxes.MENTIONS'));
        // Mencionar a si mesmo não gera aviso.
        $this->assertSame(0, Alert::admin()->where('tenantId', $t['tenant']->id)->where('title', 'like', '%mencionou você%')->count());
    }

    public function test_a_nota_de_outro_escritorio_nao_existe(): void
    {
        $t = $this->office();
        $c = $this->conversation($this->number($t));
        $note = $t['client']->post("/whatsapp/conversations/{$c->id}/notes", ['body' => 'Só nossa'])->json('id');
        $other = $this->office();
        $other['client']->get("/whatsapp/conversations/{$c->id}/events")->assertStatus(404);
        $other['client']->del("/whatsapp/notes/$note")->assertStatus(404);
        $this->assertSame(1, WhatsAppConversationEvent::admin()->where('id', $note)->count());
    }

    public function test_os_registros_automaticos_nao_tiram_da_tela_a_nota_antiga(): void
    {
        $t = $this->office();
        $c = $this->conversation($this->number($t));
        $note = $t['client']->post("/whatsapp/conversations/{$c->id}/notes", ['body' => 'Combinado na reunião'])->assertOk()->json('id');
        WhatsAppConversationEvent::admin()->where('id', $note)->update(['createdAt' => Carbon::now()->subDay()]);
        WhatsAppConversationEvent::insertRows(array_fill(0, 301, ['tenantId' => $c->tenantId, 'conversationId' => $c->id, 'type' => ConversationLog::CLOSED]), 'admin');
        $items = $t['client']->get("/whatsapp/conversations/{$c->id}/events")->assertOk()->assertJsonCount(301, 'items')->json('items');
        $this->assertSame([$note, 'NOTE', 'CLOSED'], [$items[0]['id'], $items[0]['type'], $items[300]['type']]);
    }

    public function test_adiada_sai_da_caixa_e_volta_na_hora(): void
    {
        $t = $this->office();
        $c = $this->conversation($this->number($t));
        $t['client']->post("/whatsapp/conversations/{$c->id}/read")->assertStatus(204);
        $t['client']->patch("/whatsapp/conversations/{$c->id}", ['snoozedUntil' => Carbon::now()->subHour()->toIso8601String()])->assertStatus(422);
        $t['client']->patch("/whatsapp/conversations/{$c->id}", ['snoozedUntil' => Carbon::now()->addHour()->toIso8601String()])->assertOk()->assertJsonPath('status', 'OPEN');
        $this->assertSame([], self::ids($t));
        $this->assertSame([$c->id], self::ids($t, '?status=SNOOZED'));
        // A pesquisa continua achando.
        $this->assertSame([$c->id], self::ids($t, '?q=Ana'));
        $this->assertSame(0, app(ConversationSnooze::class)->wake());

        WhatsAppConversation::admin()->where('id', $c->id)->update(['snoozedUntil' => Carbon::now()->subMinute()]);
        $this->assertSame(1, app(ConversationSnooze::class)->wake());
        $this->assertSame([$c->id], self::ids($t, '?box=UNREAD'));
        $this->assertSame(1, Alert::admin()->where('tenantId', $t['tenant']->id)->where('title', 'like', '%voltou do adiamento')->count());
        $this->assertSame(['SNOOZED', 'WOKE'], array_column($t['client']->get("/whatsapp/conversations/{$c->id}/events")->json('items'), 'type'));
    }

    public function test_a_mensagem_do_cliente_traz_a_adiada_e_a_fechada_de_volta(): void
    {
        $t = $this->office();
        $n = $this->number($t);
        $c = $this->conversation($n);
        $t['client']->patch("/whatsapp/conversations/{$c->id}", ['snoozedUntil' => Carbon::now()->addDay()->toIso8601String()])->assertOk();
        $this->conversation($n, body: 'Conseguiu ver?');
        $this->assertNull($c->refresh()->snoozedUntil);
        $t['client']->patch("/whatsapp/conversations/{$c->id}", ['status' => 'CLOSED'])->assertOk();
        $this->conversation($n, body: 'Oi?');
        $this->assertSame('OPEN', $c->refresh()->status);
        $this->assertSame(['SNOOZED', 'WOKE', 'CLOSED', 'REOPENED'], array_column($t['client']->get("/whatsapp/conversations/{$c->id}/events")->json('items'), 'type'));
    }

    public function test_prioridade_ordem_e_caixas_da_equipe(): void
    {
        $t = $this->office();
        $n = $this->number($t);
        $a = $this->conversation($n, '5511987654321');
        $b = $this->conversation($n, '5511987654322');
        WhatsAppConversation::admin()->where('id', $a->id)->update(['lastMessageAt' => Carbon::now()->subHours(2)]);
        WhatsAppConversation::admin()->where('id', $b->id)->update(['lastMessageAt' => Carbon::now()->subHour()]);
        $this->assertSame([$b->id, $a->id], self::ids($t));
        $this->assertSame([$a->id, $b->id], self::ids($t, '?sort=OLDEST'));
        $this->assertSame([$a->id, $b->id], self::ids($t, '?sort=WAITING'));
        $t['client']->patch("/whatsapp/conversations/{$a->id}", ['priority' => true, 'assignedToId' => $t['user']->id])->assertOk()->assertJsonPath('priority', true);
        $this->assertSame([$a->id, $b->id], self::ids($t, '?sort=PRIORITY'));
        $this->assertSame([$a->id], self::ids($t, '?box=PRIORITY'));

        $team = Team::admin()->create(['tenantId' => $t['tenant']->id, 'name' => 'Cível']);
        TeamMember::admin()->create(['tenantId' => $t['tenant']->id, 'teamId' => $team->id, 'userId' => $t['user']->id]);
        $this->assertSame([$a->id], self::ids($t, '?teamId='.$team->id));
        $this->assertSame([$a->id], self::ids($t, '?assignedToId='.$t['user']->id));
        $summary = $t['client']->get('/whatsapp/summary')->assertOk();
        $summary->assertJsonPath('boxes.ALL', 2)->assertJsonPath('boxes.MINE', 1)->assertJsonPath('boxes.UNASSIGNED', 1)->assertJsonPath('boxes.PRIORITY', 1);
        $this->assertSame([1], array_column($summary->json('people'), 'open'));
        $this->assertSame([['id' => $team->id, 'name' => 'Cível', 'open' => 1]], $summary->json('teams'));
    }
}
