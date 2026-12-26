<?php

namespace Tests\Feature;

use App\Core\Shared\Validators;
use App\Models\Activity;
use App\Models\AuditLog;
use App\Models\MatterParty;
use App\Models\Membership;
use App\Models\User;
use App\Modules\Agreements\AgreementSettingsService;
use Illuminate\Support\Carbon;

class AgreementConsultTest extends AgreementTestCase
{
    public function test_mostra_processo_valor_origem_e_opcoes_prontas(): void
    {
        Activity::admin()->create(['tenantId' => $this->office['tenant']->id, 'type' => 'HEARING', 'title' => 'Audiência', 'status' => 'OPEN', 'startAt' => Carbon::now()->addDays(10), 'matterId' => $this->matter->id, 'responsibleId' => $this->office['user']->id, 'createdById' => $this->office['user']->id]);
        $r = $this->ok('fl_consultar_devedor', ['cpf' => $this->cpf, 'nome_completo' => 'devedora ficticia  da SILVA'], $this->conversation());
        $this->assertCount(1, $r['processos']);
        $p = $r['processos'][0];
        $this->assertSame([$this->matter->id, 'R$ 500,00', 'valor da causa, sem atualização', true], [$p['processo_id'], $p['valor_a_vista'], $p['origem_do_valor'], $p['pode_negociar']]);
        $this->assertNotNull($p['audiencia_marcada']);
        // 500,00 + 8% = 540,00: 2 de 270,00 e 3 de 180,00.
        $this->assertSame([[1, 50000, 50000], [2, 27000, 54000], [3, 18000, 54000]], array_map(static fn ($o) => [$o['parcelas'], $o['valor_parcela_centavos'], $o['total_centavos']], $p['opcoes']));
        $this->assertStringNotContainsString($this->cpf, json_encode($r));
    }

    public function test_segundo_dado_vale_por_nascimento_ou_pelo_telefone_da_conversa_nunca_pelo_do_corpo(): void
    {
        $this->ok('fl_consultar_devedor', ['cpf' => $this->cpf, 'data_nascimento' => '1990-05-20'], $this->conversation());
        // Sem o nono dígito, como o WhatsApp mostra números antigos.
        $this->ok('fl_consultar_devedor', ['cpf' => $this->cpf], $this->conversation(['X-Libredesk-Contact-Phone' => '554599990001']));
        $this->refused('IDENTIDADE_NAO_CONFIRMADA', 'fl_consultar_devedor', ['cpf' => $this->cpf], $this->conversation(['X-Libredesk-Contact-Phone' => '5545999990002']));
        $this->refused('INDISPONIVEL', 'fl_consultar_devedor', ['cpf' => $this->cpf, 'telefone' => '45999990001'], $this->conversation());
        $this->refused('IDENTIDADE_NAO_CONFIRMADA', 'fl_consultar_devedor', ['cpf' => $this->cpf, 'nome_completo' => 'Devedora'], $this->conversation());
    }

    public function test_dado_errado_e_cpf_inexistente_respondem_igual_e_a_sexta_tentativa_bloqueia(): void
    {
        $conversation = $this->conversation();
        $wrong = $this->refused('IDENTIDADE_NAO_CONFIRMADA', 'fl_consultar_devedor', ['cpf' => $this->cpf, 'nome_completo' => 'Outra Pessoa Qualquer'], $conversation);
        $missing = $this->refused('IDENTIDADE_NAO_CONFIRMADA', 'fl_consultar_devedor', ['cpf' => Validators::cpfFromBase('987654321'), 'nome_completo' => 'Outra Pessoa Qualquer'], $conversation);
        $this->assertSame($wrong, $missing);
        for ($i = 3; $i <= 5; $i++) {
            $this->refused('IDENTIDADE_NAO_CONFIRMADA', 'fl_consultar_devedor', ['cpf' => $this->cpf, 'nome_completo' => 'Outra Pessoa Qualquer'], $this->next($conversation));
        }
        $blocked = $this->refused('IDENTIDADE_NAO_CONFIRMADA', 'fl_consultar_devedor', ['cpf' => $this->cpf, 'nome_completo' => $this->debtor->name], $this->next($conversation));
        $this->assertStringContainsString('tentativas', $blocked);
    }

    public function test_so_aparece_processo_em_que_a_pessoa_e_cobrada(): void
    {
        [$other] = $this->person($this->office, 'Outra Devedora Fictícia');
        $this->lawsuit($this->office, $other);
        $reverse = $this->lawsuit($this->office, $other);
        MatterParty::admin()->create(['tenantId' => $this->office['tenant']->id, 'matterId' => $reverse->id, 'contactId' => $this->debtor->id, 'pole' => 'ACTIVE']);
        $r = $this->ok('fl_consultar_devedor', ['cpf' => $this->cpf, 'nome_completo' => $this->debtor->name], $this->conversation());
        $this->assertSame([$this->matter->id], array_column($r['processos'], 'processo_id'));
    }

    public function test_segredo_advogado_e_processo_encerrado_ficam_com_a_equipe(): void
    {
        $this->office['client']->patch("/agreements/matters/{$this->matter->id}/debtor-lawyer", ['debtorHasLawyer' => true])->assertOk();
        $closed = $this->lawsuit($this->office, $this->debtor, ['status' => 'CLOSED']);
        $secret = $this->lawsuit($this->office, $this->debtor, ['judicialSecrecy' => true]);
        $r = $this->ok('fl_consultar_devedor', ['cpf' => $this->cpf, 'nome_completo' => $this->debtor->name], $this->conversation());
        $this->assertEqualsCanonicalizing([$this->matter->id, $closed->id], array_column($r['processos'], 'processo_id'));
        foreach ($r['processos'] as $p) {
            $this->assertFalse($p['pode_negociar']);
            $this->assertStringStartsWith('PRECISA_EQUIPE: ', $p['motivo']);
            $this->assertArrayNotHasKey('opcoes', $p);
        }
        $this->assertArrayHasKey('outros_assuntos', $r);
        $this->assertStringNotContainsString($secret->id, json_encode($r));
    }

    public function test_tarefa_de_acordo_da_equipe_ocupa_o_processo_e_a_descumprida_pede_autorizacao(): void
    {
        $task = $this->agreementTask('OPEN', "PARCELA 01 - VENCIMENTO: 08/01/2026 - VALOR: R$ 1.175,00 - STATUS: Recebido em 08/01/2026 (Equipe)\nParc. 02 ..... Venc.: 08/02/2026 ..... Valor: R$ 175,00 ..... Status: PENDENTE ..... Atualizado em:");
        $consult = fn () => $this->ok('fl_consultar_devedor', ['cpf' => $this->cpf, 'nome_completo' => $this->debtor->name], $this->conversation())['processos'][0];
        $p = $consult();
        $this->assertStringStartsWith('ACORDO_EM_ANDAMENTO: ', $p['motivo']);
        $this->assertSame([[1, 'R$ 1.175,00', 'paga em 08/01/2026'], [2, 'R$ 175,00', 'vencida']], array_map(static fn ($x) => [$x['numero'], $x['valor'], $x['situacao']], $p['acordos'][0]['parcelas']));
        $task->update(['status' => 'DONE']);
        $p = $consult();
        $this->assertFalse($p['pode_negociar']);
        $this->assertStringStartsWith('PRECISA_AUTORIZACAO: ', $p['motivo']);
    }

    public function test_chave_presa_ao_escritorio_e_a_caixa_e_separada_das_outras(): void
    {
        $args = ['cpf' => $this->cpf, 'nome_completo' => $this->debtor->name];
        config(['orvya.atende_tools_token_hash' => hash('sha256', 'token-do-atende')]);
        $this->tool('fl_consultar_devedor', $args, $this->conversation(), 'token-do-atende')->assertStatus(401);
        $this->tool('orvya_planos', [], $this->conversation())->assertStatus(401);
        $this->tool('fl_consultar_devedor', $args, $this->conversation(['X-Libredesk-Inbox-Id' => '16']))->assertStatus(403);
        $this->tool('fl_nao_existe', [], $this->conversation())->assertStatus(404);

        // Outro escritório, com a mesma pessoa: a chave dele não acha nada deste.
        $other = $this->createTenantWithOwner();
        [, $otherKey] = $this->enable($other);
        $answer = $this->tool('fl_consultar_devedor', $args, $this->conversation(), $otherKey)->assertOk()->json();
        $this->assertStringStartsWith('IDENTIDADE_NAO_CONFIRMADA: ', $answer['erro']);

        app(AgreementSettingsService::class)->revokeKey($this->settings);
        $this->tool('fl_consultar_devedor', $args, $this->conversation())->assertStatus(401);
        $this->assertTrue($this->tool('fl_consultar_devedor', $args, $this->conversation(), $otherKey)->json('ok') === false);
    }

    public function test_auditoria_sem_dado_pessoal_em_nome_do_usuario_tecnico_que_nao_entra(): void
    {
        $conversation = $this->conversation();
        $this->ok('fl_consultar_devedor', ['cpf' => $this->cpf, 'nome_completo' => $this->debtor->name], $conversation);
        $log = AuditLog::admin()->where('tenantId', $this->office['tenant']->id)->where('action', 'agreement.tool')->firstOrFail();
        $this->assertSame([$this->settings->technicalUserId, 'fl_consultar_devedor', 'feito', $conversation['X-Libredesk-Conversation-UUID'], $conversation['X-Libredesk-Message-UUID']],
            [$log->actorId, $log->after['ferramenta'], $log->after['resultado'], $log->after['conversa'], $log->after['mensagem']]);
        $this->assertStringNotContainsString($this->cpf, json_encode($log));
        $this->assertStringNotContainsString($this->debtor->name, json_encode($log, JSON_UNESCAPED_UNICODE));
        $user = User::admin()->findOrFail($this->settings->technicalUserId);
        $this->assertSame(['Assistente WhatsApp', false], [$user->name, $user->isActive]);
        $this->assertSame('INACTIVE', Membership::admin()->where('userId', $user->id)->value('status'));
    }

    public function test_consulta_continua_com_a_chave_geral_desligada(): void
    {
        $this->settings->update(['writesEnabled' => false]);
        $this->ok('fl_consultar_devedor', ['cpf' => $this->cpf, 'nome_completo' => $this->debtor->name], $this->conversation());
    }
}
