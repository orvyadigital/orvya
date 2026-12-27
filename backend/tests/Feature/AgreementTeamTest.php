<?php

namespace Tests\Feature;

use App\Core\Context\Ctx;
use App\Core\Jobs\JobsService;
use App\Core\Support\Crypto;
use App\Models\Activity;
use App\Models\Agreement;
use App\Models\AgreementAuthorization;
use App\Models\AgreementEvent;
use App\Models\Alert;
use App\Models\AuditLog;
use App\Models\Team;
use App\Models\TeamMember;
use App\Modules\Agreements\AgreementEvents;
use App\Modules\Agreements\AgreementSteps;
use App\Modules\Efi\EfiClient;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;

/** O lado da equipe: autorizações, configuração e avisos ao atendimento. */
class AgreementTeamTest extends AgreementTestCase
{
    private const HOOK = 'https://example.com/avisos';

    protected function setUp(): void
    {
        parent::setUp();
        // Os testes rodam sem DNS: a conferência do endereço público fica com o teste da configuração.
        $this->app->bind(AgreementEvents::class, static fn ($app) => new class($app->make(JobsService::class)) extends AgreementEvents
        {
            protected function assertPublic(string $url): void {}
        });
    }

    /** @param list<array{vencimento: string, valor_centavos: int}> $installments */
    private static function body(array $installments): array
    {
        return array_map(static fn (array $p) => ['dueDate' => $p['vencimento'], 'value' => number_format($p['valor_centavos'] / 100, 2, '.', '')], $installments);
    }

    public function test_assistente_pede_a_equipe_decide_e_o_acordo_passa_a_caber(): void
    {
        $this->ready();
        $conversation = $this->identified();
        $four = self::installments(4, 13500);
        $ask = ['processo_id' => $this->matter->id, 'parcelas' => $four, 'motivo' => 'Perdeu o emprego.'];
        $first = $this->ok('fl_pedir_autorizacao', $ask, $conversation);
        $again = $this->ok('fl_pedir_autorizacao', $ask, $this->next($conversation));
        $this->assertSame([$first['pedido_id'], 'esperando a equipe decidir'], [$again['pedido_id'], $again['situacao']]);
        $this->assertSame(1, Alert::admin()->where('tenantId', $this->office['tenant']->id)->where('title', 'Pedido de autorização de acordo')->count());
        // Pedir não autoriza.
        $prepare = ['processo_id' => $this->matter->id, 'parcelas' => $four, 'liberar_bloqueado' => false];
        $this->refused('FORA_DO_LIMITE', 'fl_preparar_acordo', $prepare, $this->next($conversation));

        $pending = $this->office['client']->get('/agreements/authorizations')->assertOk()->json();
        $this->assertSame([$first['pedido_id']], array_column($pending, 'id'));
        $this->office['client']->post("/agreements/authorizations/{$first['pedido_id']}/decide", ['approve' => true, 'installments' => self::body($four), 'validDays' => 2])->assertOk()->assertJson(['status' => 'APPROVED']);
        $this->office['client']->post("/agreements/authorizations/{$first['pedido_id']}/decide", ['approve' => false])->assertStatus(409);
        $this->assertSame('autorizado pela equipe', $this->ok('fl_pedir_autorizacao', $ask, $this->next($conversation))['situacao']);
        $this->preview($four, $this->next($conversation));

        $this->office['client']->post("/agreements/authorizations/{$first['pedido_id']}/revoke")->assertOk()->assertJson(['status' => 'REVOKED']);
        $this->refused('FORA_DO_LIMITE', 'fl_preparar_acordo', $prepare, $this->next($conversation));
        $this->assertSame(1, AuditLog::admin()->where('tenantId', $this->office['tenant']->id)->where('action', 'agreement.authorization.approve')->count());
    }

    public function test_aprovar_com_outra_condicao_vale_so_para_ela(): void
    {
        $this->ready();
        $conversation = $this->identified();
        $id = $this->ok('fl_pedir_autorizacao', ['processo_id' => $this->matter->id, 'parcelas' => self::installments(6, 9000), 'motivo' => 'Quer 6 vezes.'], $conversation)['pedido_id'];
        $other = self::installments(4, 13500);
        $uneven = self::body($other);
        $uneven[0]['value'] = '1.00';
        $this->office['client']->post("/agreements/authorizations/$id/decide", ['approve' => true, 'installments' => $uneven])->assertStatus(422);
        $this->office['client']->post("/agreements/authorizations/$id/decide", ['approve' => true, 'installments' => []])->assertStatus(422);
        $this->office['client']->post("/agreements/authorizations/$id/decide", ['approve' => true, 'installments' => self::body($other)])->assertOk();
        $this->refused('FORA_DO_LIMITE', 'fl_preparar_acordo', ['processo_id' => $this->matter->id, 'parcelas' => self::installments(6, 9000), 'liberar_bloqueado' => false], $this->next($conversation));
        $this->preview($other, $this->next($conversation));
        $authorized = $this->ok('fl_consultar_devedor', ['cpf' => $this->cpf, 'nome_completo' => $this->debtor->name], $this->next($conversation))['processos'][0]['autorizacoes'];
        $this->assertSame($other[3]['vencimento'], $authorized[0]['parcelas_autorizadas'][3]['vencimento']);
    }

    public function test_so_coordenador_ou_administrador_decide_e_so_administrador_configura(): void
    {
        $member = $this->addMember($this->office['tenant']->id, 'COLLABORATOR');
        $terms = ['installments' => self::body(self::installments(4, 13500))];
        $member['client']->post("/agreements/matters/{$this->matter->id}/authorizations", $terms)->assertStatus(403);
        $member['client']->get('/agreements/settings')->assertStatus(403);
        $member['client']->post('/agreements/settings/key')->assertStatus(403);
        $this->office['client']->post("/agreements/matters/{$this->matter->id}/authorizations", $terms)->assertStatus(201);
        $card = $this->office['client']->get("/agreements/matters/{$this->matter->id}")->assertOk()->json();
        $this->assertSame([true, false, 'APPROVED'], [$card['canDecide'], $card['debtorHasLawyer'], $card['authorizations'][0]['status']]);

        $other = $this->createTenantWithOwner();
        $other['client']->get("/agreements/matters/{$this->matter->id}")->assertStatus(404);
        $other['client']->get('/agreements/settings')->assertStatus(404);
        $this->assertArrayNotHasKey('agreements', $other['client']->get('/auth/me')->json('features'));
        $this->assertTrue($this->office['client']->get('/auth/me')->json('features.agreements'));
    }

    public function test_configuracao_so_liga_completa_e_a_chave_aparece_uma_vez(): void
    {
        $this->settings->update(['writesEnabled' => false]);
        $this->office['client']->patch('/agreements/settings', ['writesEnabled' => true])->assertStatus(422);
        $this->ready();
        $view = $this->office['client']->patch('/agreements/settings', ['writesEnabled' => true, 'surchargePct' => 10, 'minInstallment' => '120.00'])->assertOk()->json();
        $this->assertSame([true, [], 120.0], [$view['writesEnabled'], $view['pending'], (float) $view['minInstallment']]);
        $this->office['client']->patch('/agreements/settings', ['webhookUrl' => 'http://example.com/x'])->assertStatus(422);
        $this->office['client']->patch('/agreements/settings', ['webhookUrl' => 'https://127.0.0.1/x'])->assertStatus(422);

        $key = $this->office['client']->post('/agreements/settings/key')->assertStatus(201)->json('key');
        $this->assertStringNotContainsString($key, (string) $this->office['client']->get('/agreements/settings')->getContent());
        $this->tool('fl_consultar_devedor', ['cpf' => $this->cpf], $this->conversation())->assertStatus(401);
        $this->tool('fl_consultar_devedor', ['cpf' => $this->cpf], $this->conversation(), $key)->assertOk();
        $this->office['client']->del('/agreements/settings/key')->assertOk();
        $this->tool('fl_consultar_devedor', ['cpf' => $this->cpf], $this->conversation(), $key)->assertStatus(401);
        $this->assertStringNotContainsString($key, json_encode(AuditLog::admin()->where('tenantId', $this->office['tenant']->id)->get()));
    }

    public function test_avisos_assinados_sem_dado_pessoal_e_repetidos_com_o_mesmo_id(): void
    {
        $odsign = $this->ready();
        $secret = 'segredo-de-teste';
        $this->settings->update(['webhookUrl' => self::HOOK, 'webhookSecretEnc' => Crypto::encrypt($secret)]);
        $sent = [];
        $status = 503;
        Http::fake(['example.com/*' => static function (Request $r) use (&$sent, &$status) {
            $sent[] = $r;

            return Http::response('', $status);
        }]);
        $deliver = static fn () => app(AgreementEvents::class)->deliverDue();
        [$a, $conversation] = $this->agreed();
        $this->work();
        $this->sign($odsign, $a);
        $this->work();
        $this->assertSame(['acordo_assinado', 'boletos_prontos'], AgreementEvent::admin()->where('tenantId', $a->tenantId)->orderBy('createdAt')->orderBy('event')->pluck('event')->all());

        $deliver();
        $deliver();
        // O envio percorre todos os escritórios, inclusive os de outros testes: valem os deste acordo.
        $mine = static function () use (&$sent, $a): array {
            return array_values(array_filter($sent, static fn (Request $r) => $r['acordo_id'] === $a->id));
        };
        $this->assertCount(2, $mine());
        $status = 200;
        $this->travel(2)->minutes();
        $deliver();
        $this->travel(2)->hours();
        $deliver();
        $this->assertCount(4, $mine());
        $first = array_values(array_filter($mine(), static fn (Request $r) => $r['evento'] === 'acordo_assinado'));
        $this->assertSame($first[0]->body(), $first[1]->body());
        $body = $first[1]->data();
        $this->assertEqualsCanonicalizing(['evento_id', 'evento', 'ocorrido_em', 'conversa_uuid', 'acordo_id', 'processo_id'], array_keys($body));
        $this->assertSame([$a->id, $conversation['X-Libredesk-Conversation-UUID'], $this->matter->id], [$body['acordo_id'], $body['conversa_uuid'], $body['processo_id']]);
        $time = $first[1]->header('X-Orvya-Timestamp')[0];
        $this->assertSame(hash_hmac('sha256', $time.'.'.$first[1]->body(), $secret), $first[1]->header('X-Orvya-Signature')[0]);
        $this->assertSame(2, AgreementEvent::admin()->where('tenantId', $a->tenantId)->where('status', 'DELIVERED')->count());
    }

    public function test_aviso_desiste_depois_de_um_dia_e_sem_endereco_nao_existe(): void
    {
        $odsign = $this->ready();
        [$a] = $this->agreed();
        $this->work();
        $this->sign($odsign, $a);
        $this->work();
        $this->assertSame(0, AgreementEvent::admin()->where('tenantId', $a->tenantId)->count());

        $this->settings->update(['webhookUrl' => self::HOOK, 'webhookSecretEnc' => Crypto::encrypt('x')]);
        Http::fake(['example.com/*' => Http::response('', 500)]);
        Ctx::runAsTenant($a->tenantId, fn () => app(AgreementEvents::class)->agreement(Agreement::query()->findOrFail($a->id), $this->settings->fresh(), 'parcela_paga', ':1'));
        for ($i = 0; $i < 20; $i++) {
            app(AgreementEvents::class)->deliverDue();
            $this->travel(4)->hours();
        }
        $event = AgreementEvent::admin()->where('tenantId', $a->tenantId)->firstOrFail();
        $this->assertSame('GIVEN_UP', $event->status);
        $this->assertGreaterThan(5, $event->attempts);
    }

    public function test_decisao_da_equipe_avisa_a_conversa_que_pediu(): void
    {
        $this->ready();
        $this->settings->update(['webhookUrl' => self::HOOK, 'webhookSecretEnc' => Crypto::encrypt('x')]);
        $conversation = $this->identified();
        $id = $this->ok('fl_pedir_autorizacao', ['processo_id' => $this->matter->id, 'parcelas' => self::installments(4, 13500), 'motivo' => 'Teste.'], $conversation)['pedido_id'];
        $this->office['client']->post("/agreements/authorizations/$id/decide", ['approve' => false, 'note' => 'Não dá.'])->assertOk();
        $event = AgreementEvent::admin()->where('tenantId', $this->office['tenant']->id)->firstOrFail();
        $this->assertSame(['autorizacao_decidida', $conversation['X-Libredesk-Conversation-UUID'], null], [$event->event, $event->payload['conversa_uuid'], $event->payload['acordo_id']]);
        $this->assertSame('REFUSED', AgreementAuthorization::admin()->findOrFail($id)->status);
    }

    public function test_cada_parcela_paga_e_a_falha_repetida_dos_boletos_avisam_uma_vez(): void
    {
        EfiClient::resetTokens();
        EfiClient::$retryDelaysMs = [0, 0, 0];
        $odsign = $this->ready($efi = new EfiFake('https://cobrancas-h.api.efipay.com.br'));
        $this->settings->update(['webhookUrl' => self::HOOK, 'webhookSecretEnc' => Crypto::encrypt('x')]);
        [$a] = $this->agreed();
        $this->work();
        $efi->listingBehind = true;
        $break = static fn () => $efi->failNext['/v1/charge/one-step'] = ['status' => 503];
        $break();
        $this->sign($odsign, $a);
        $this->work();
        $events = static fn (string $event): int => AgreementEvent::admin()->where('tenantId', $a->tenantId)->where('event', $event)->count();
        for ($i = 0; $i < 4; $i++) {
            $this->travel(4)->hours();
            $break();
            app(AgreementSteps::class)->resume();
        }
        $this->assertGreaterThanOrEqual(3, $a->fresh()->failures);
        $this->assertSame([1, 0], [$events('boletos_falharam'), $events('boletos_prontos')]);

        $efi->failNext = [];
        $efi->listingBehind = false;
        $this->travel(4)->hours();
        app(AgreementSteps::class)->resume();
        $this->assertSame(1, $events('boletos_prontos'));

        $task = Activity::admin()->findOrFail($a->fresh()->activityId);
        $task->update(['description' => str_replace('STATUS: PENDENTE', 'STATUS: Recebido em 27/12/2026', (string) $task->description)]);
        for ($i = 0; $i < 2; $i++) {
            app(AgreementSteps::class)->resume();
        }
        $this->assertSame(3, $events('parcela_paga'));
    }

    public function test_equipe_responsavel_recebe_a_tarefa_e_os_avisos(): void
    {
        $odsign = $this->ready();
        $tenantId = $this->office['tenant']->id;
        $member = $this->addMember($tenantId, 'COLLABORATOR');
        $team = Team::admin()->create(['tenantId' => $tenantId, 'name' => 'Agenda de acordos']);
        $this->office['client']->patch('/agreements/settings', ['responsibleTeamId' => $team->id])->assertStatus(422);
        TeamMember::insertRows([['tenantId' => $tenantId, 'teamId' => $team->id, 'userId' => $member['user']->id]]);
        $view = $this->office['client']->patch('/agreements/settings', ['responsibleTeamId' => $team->id])->assertOk()->json();
        $this->assertSame([null, $team->id, []], [$view['responsibleId'], $view['responsibleTeamId'], $view['pending']]);
        $this->assertContains($team->id, array_column($view['options']['teams'], 'id'));

        [$a, $conversation] = $this->agreed();
        $this->work();
        $this->sign($odsign, $a);
        $this->work();
        $task = Activity::admin()->findOrFail($a->fresh()->activityId);
        $protocol = Activity::admin()->findOrFail($a->fresh()->protocolActivityId);
        $this->assertSame([null, $team->id, null, $team->id], [$task->responsibleId, $task->responsibleTeamId, $protocol->responsibleId, $protocol->responsibleTeamId]);
        $this->assertNotNull($a->fresh()->slipsAttachedAt);

        $other = $this->lawsuit($this->office, $this->debtor);
        $this->ok('fl_pedir_autorizacao', ['processo_id' => $other->id, 'parcelas' => self::installments(4, 13500), 'motivo' => 'Teste.'], $this->next($conversation));
        $this->assertTrue(Alert::admin()->where('tenantId', $tenantId)->where('userId', $member['user']->id)->where('title', 'Pedido de autorização de acordo')->exists());

        $view = $this->office['client']->patch('/agreements/settings', ['responsibleId' => $this->office['user']->id])->assertOk()->json();
        $this->assertNull($view['responsibleTeamId']);
    }
}
