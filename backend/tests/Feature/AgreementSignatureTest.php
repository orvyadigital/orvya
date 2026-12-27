<?php

namespace Tests\Feature;

use App\Core\Support\Crypto;
use App\Models\Agreement;
use App\Models\AgreementAuthorization;
use App\Models\AgreementEvent;
use App\Models\AgreementInstallment;
use App\Models\Document;
use App\Models\Matter;
use App\Models\OdsignEnvelope;
use App\Modules\Agreements\AgreementDocument;
use App\Modules\Agreements\AgreementSteps;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Redis;

class AgreementSignatureTest extends AgreementTestCase
{
    private function creations(OdsignFake $odsign): int
    {
        return count(array_filter($odsign->requests, static fn (array $r) => $r['method'] === 'POST' && $r['path'] === '/envelopes'));
    }

    private function authorize(array $installments, array $extra = [], ?Matter $matter = null): AgreementAuthorization
    {
        return AgreementAuthorization::admin()->create($extra + [
            'tenantId' => $this->office['tenant']->id, 'matterId' => ($matter ?? $this->matter)->id, 'status' => 'APPROVED', 'requestKey' => 'teste', 'reason' => 'Teste',
            'requested' => [], 'granted' => array_map(static fn (array $p) => ['dueDate' => $p['vencimento'], 'cents' => $p['valor_centavos']], $installments),
            'decidedById' => $this->office['user']->id, 'decidedAt' => Carbon::now(), 'expiresAt' => Carbon::now()->addDays(2),
        ]);
    }

    public function test_previa_sim_em_outra_mensagem_um_documento_e_uma_assinatura(): void
    {
        $odsign = $this->ready();
        $conversation = $this->identified();
        $preview = $this->preview(self::installments(3, 18000), $conversation);
        $this->assertSame(['R$ 540,00', 3, false], [$preview['total'], $preview['quantidade_de_parcelas'], $preview['feito']]);
        $this->assertStringNotContainsString('999990001', json_encode($preview));
        $this->assertSame(0, Agreement::admin()->where('matterId', $this->matter->id)->count());
        $this->travel(30)->seconds();
        $answer = $this->ok('fl_confirmar_acordo', ['previa_id' => $preview['previa_id']], $this->next($conversation));
        $this->assertSame('em preparo', $answer['situacao']);
        $this->work();

        $a = Agreement::admin()->findOrFail($answer['acordo_id']);
        $this->assertSame('AWAITING_SIGNATURE', $a->status);
        $this->assertSame(1, Document::admin()->where('matterId', $this->matter->id)->count());
        $this->assertSame(1, $this->creations($odsign));
        $values = $this->filled[0];
        $this->assertSame(['540,00', '3', '180,00'], [$values['Valor_Total'], $values['Qtd_Parcelas'], $values['Valor_Parcela']]);
        $this->assertStringContainsString('meses subsequentes', $this->terms[0]);
        $fields = json_encode($odsign->last('POST', '/envelopes')['fields']);
        $this->assertStringContainsString('45999990001', preg_replace('/\D/', '', $fields));
        $this->assertStringContainsString('document', $fields);
        $view = $this->ok('fl_situacao_acordo', ['processo_id' => $this->matter->id], $this->next($conversation));
        $this->assertSame('aguardando assinatura', $view['situacao']);
        $this->assertSame('ACORDO_EM_ANDAMENTO', substr($this->refused('ACORDO_EM_ANDAMENTO', 'fl_preparar_acordo', ['processo_id' => $this->matter->id, 'parcelas' => self::installments(1, 50000), 'liberar_bloqueado' => false], $this->next($conversation)), 0, 19));
    }

    public function test_parcela_unica_sai_no_termo_com_um_so_vencimento(): void
    {
        $this->ready();
        $conversation = $this->identified();
        $id = $this->preview(self::installments(1, 50000), $conversation)['previa_id'];
        $this->travel(30)->seconds();
        $answer = $this->ok('fl_confirmar_acordo', ['previa_id' => $id], $this->next($conversation));
        $this->work();
        $this->assertSame('AWAITING_SIGNATURE', Agreement::admin()->findOrFail($answer['acordo_id'])->status);
        $this->assertStringContainsString('que será pago mediante boleto bancário', $this->terms[0]);
        $this->assertStringNotContainsString('parcelas', $this->terms[0]);
    }

    public function test_confirmar_na_mesma_mensagem_ou_em_outra_conversa_e_recusado(): void
    {
        $this->ready();
        $conversation = $this->identified();
        $id = $this->preview(self::installments(3, 18000), $conversation)['previa_id'];
        $this->travel(30)->seconds();
        $this->refused('AGUARDANDO_RESPOSTA_DO_DEVEDOR', 'fl_confirmar_acordo', ['previa_id' => $id], $conversation);
        $this->refused('NAO_ENCONTRADO', 'fl_confirmar_acordo', ['previa_id' => $id], $this->next($this->identified()));
        $this->refused('IDENTIDADE_NAO_CONFIRMADA', 'fl_confirmar_acordo', ['previa_id' => $id], $this->conversation());
        $this->assertSame(0, Agreement::admin()->where('matterId', $this->matter->id)->count());
    }

    public function test_fora_do_limite_so_com_autorizacao_exata_valida_e_do_mesmo_processo(): void
    {
        $this->ready();
        $conversation = $this->identified();
        $prepare = fn (array $installments) => ['processo_id' => $this->matter->id, 'parcelas' => $installments, 'liberar_bloqueado' => false];
        $proposals = ['quatro parcelas' => self::installments(4, 13500), 'parcela de 99,99' => self::installments(3, 9999), 'soma diferente' => self::installments(3, 17000), 'primeira em 31 dias' => self::installments(3, 18000, 31)];
        $other = $this->lawsuit($this->office, $this->debtor);
        foreach ($proposals as $installments) {
            $this->refused('FORA_DO_LIMITE', 'fl_preparar_acordo', $prepare($installments), $conversation);
            $authorization = $this->authorize($installments, ['expiresAt' => Carbon::now()->subMinute()]);
            $this->refused('FORA_DO_LIMITE', 'fl_preparar_acordo', $prepare($installments), $conversation);
            $authorization->update(['expiresAt' => Carbon::now()->addDay(), 'matterId' => $other->id]);
            $this->refused('FORA_DO_LIMITE', 'fl_preparar_acordo', $prepare($installments), $conversation);
            $authorization->update(['matterId' => $this->matter->id, 'granted' => [['dueDate' => self::day(20), 'cents' => 54000]]]);
            $this->refused('FORA_DO_LIMITE', 'fl_preparar_acordo', $prepare($installments), $conversation);
            $authorization->update(['granted' => array_map(static fn (array $p) => ['dueDate' => $p['vencimento'], 'cents' => $p['valor_centavos']], $installments)]);
            $id = $this->preview($installments, $conversation)['previa_id'];
        }
        // A autorização vale para um acordo só.
        $this->travel(30)->seconds();
        $this->ok('fl_confirmar_acordo', ['previa_id' => $id], $this->next($conversation));
        $this->assertSame(['USED'], AgreementAuthorization::admin()->where('id', $authorization->id)->pluck('status')->all());
    }

    public function test_parcelas_que_o_modelo_nao_escreve_sao_recusadas_mesmo_com_autorizacao(): void
    {
        $this->ready();
        $conversation = $this->identified();
        $uneven = self::installments(2, 27000);
        $uneven[1]['valor_centavos'] = 26000;
        $past = [['vencimento' => self::day(-1), 'valor_centavos' => 50000]];
        foreach ([$uneven, $past, array_reverse(self::installments(2, 27000)), [['vencimento' => '2027-02-30', 'valor_centavos' => 50000]], []] as $installments) {
            $this->authorize($installments);
            $this->refused('FORA_DO_LIMITE', 'fl_preparar_acordo', ['processo_id' => $this->matter->id, 'parcelas' => $installments, 'liberar_bloqueado' => false], $conversation);
        }
        $this->refused('PRECISA_EQUIPE', 'fl_preparar_acordo', ['processo_id' => $this->matter->id, 'parcelas' => self::installments(1, 50000), 'liberar_bloqueado' => 'sim'], $conversation);
    }

    public function test_confirmar_duas_vezes_faz_um_acordo_e_um_envio(): void
    {
        $odsign = $this->ready();
        $conversation = $this->identified();
        $id = $this->preview(self::installments(3, 18000), $conversation)['previa_id'];
        $second = $this->preview(self::installments(1, 50000), $conversation)['previa_id'];
        $this->travel(30)->seconds();
        $first = $this->ok('fl_confirmar_acordo', ['previa_id' => $id], $this->next($conversation));
        $again = $this->ok('fl_confirmar_acordo', ['previa_id' => $id], $this->next($conversation));
        $this->assertSame($first['acordo_id'], $again['acordo_id']);
        $this->refused('ACORDO_EM_ANDAMENTO', 'fl_confirmar_acordo', ['previa_id' => $second], $this->next($conversation));
        $this->work();
        app(AgreementSteps::class)->advance($first['acordo_id']);
        $this->assertSame([1, 3, 1], [Agreement::admin()->where('matterId', $this->matter->id)->count(), AgreementInstallment::admin()->where('agreementId', $first['acordo_id'])->count(), $this->creations($odsign)]);
    }

    public function test_confirmacoes_ao_mesmo_tempo_em_dois_processos_fazem_um_acordo(): void
    {
        $this->ready();
        $conversation = $this->identified();
        $id = $this->preview(self::installments(3, 18000), $conversation)['previa_id'];
        $this->travel(30)->seconds();
        $start = microtime(true) + 0.5;
        $file = (string) tempnam(sys_get_temp_dir(), 'acordo');
        $confirm = function () use ($id, $conversation, $start): string {
            // Cada processo com as suas conexões: a trava que conta é a do banco.
            foreach (array_keys((array) config('database.connections')) as $name) {
                DB::purge($name);
            }
            Redis::purge('default');
            Redis::purge('cache');
            usleep((int) max(0, ($start - microtime(true)) * 1_000_000));

            return (string) $this->tool('fl_confirmar_acordo', ['previa_id' => $id], $this->next($conversation))->json('resultado.acordo_id');
        };
        $pid = pcntl_fork();
        if ($pid === 0) {
            file_put_contents($file, $confirm());
            // Sai sem passar pelo encerramento do PHPUnit.
            posix_kill((int) getmypid(), SIGKILL);
        }
        $mine = $confirm();
        pcntl_waitpid($pid, $status);
        $other = (string) file_get_contents($file);
        unlink($file);
        $this->assertNotSame('', $mine);
        $this->assertSame($mine, $other);
        $this->assertSame([1, 3], [Agreement::admin()->where('matterId', $this->matter->id)->count(), AgreementInstallment::admin()->where('agreementId', $mine)->count()]);
    }

    public function test_o_banco_nao_aceita_dois_acordos_ativos_no_mesmo_processo(): void
    {
        $this->ready();
        [$a] = $this->agreed();
        $this->expectException(UniqueConstraintViolationException::class);
        Agreement::admin()->create(['previewId' => 'outra'] + collect($a->getAttributes())->only(['tenantId', 'matterId', 'contactId', 'status', 'conversationId', 'previewMessageId', 'confirmMessageId', 'total', 'phone'])->all());
    }

    public function test_envio_sem_resposta_procura_o_envelope_antes_de_criar_outro(): void
    {
        $odsign = $this->ready();
        [$a] = $this->agreed();
        $odsign->failNext['POST /envelopes'] = ['status' => 504];
        $this->work();
        $a->refresh();
        $this->assertSame(['PREPARING', 'envelope', 1], [$a->status, $a->failedStep, $this->creations($odsign)]);
        $this->assertNotNull($a->envelopeRequestedAt);

        // Ainda na dúvida: espera, sem criar outro.
        app(AgreementSteps::class)->advance($a->id);
        $this->assertSame(1, $this->creations($odsign));

        // O ODSign tinha criado: o acordo assume o envelope que já existe.
        $odsign->seed(['subject' => (new \ReflectionMethod(AgreementDocument::class, 'subject'))->invoke(null, $a->load(['matter', 'contact']))]);
        app(AgreementSteps::class)->advance($a->id);
        $a->refresh();
        $this->assertSame(['AWAITING_SIGNATURE', null, 1], [$a->status, $a->failedStep, $this->creations($odsign)]);
        $this->assertSame($this->matter->id, OdsignEnvelope::admin()->findOrFail($a->envelopeId)->matterId);
    }

    public function test_reenvio_do_link_uma_vez_a_cada_quinze_minutos_e_so_sem_assinatura(): void
    {
        $odsign = $this->ready();
        [$a, $conversation] = $this->agreed();
        $this->refused('ASSINATURA_PENDENTE', 'fl_reenviar_assinatura', ['acordo_id' => $a->id], $conversation);
        $this->work();
        $this->assertTrue($this->ok('fl_reenviar_assinatura', ['acordo_id' => $a->id], $conversation)['feito']);
        $this->refused('ASSINATURA_PENDENTE', 'fl_reenviar_assinatura', ['acordo_id' => $a->id], $this->next($conversation));
        $this->travel(16)->minutes();
        $this->ok('fl_reenviar_assinatura', ['acordo_id' => $a->id], $this->next($conversation));
        $this->assertCount(2, array_filter($odsign->requests, static fn (array $r) => str_ends_with($r['path'], '/resend')));
        $this->refused('IDENTIDADE_NAO_CONFIRMADA', 'fl_reenviar_assinatura', ['acordo_id' => $a->id], $this->conversation());
    }

    public function test_recusa_anulacao_e_prazo_do_termo_liberam_o_processo(): void
    {
        $odsign = $this->ready();
        $this->settings->update(['webhookUrl' => 'https://example.com/avisos', 'webhookSecretEnc' => Crypto::encrypt('x')]);
        [$a] = $this->agreed();
        $this->work();
        $envelope = OdsignEnvelope::admin()->findOrFail($a->fresh()->envelopeId);
        $envelope->update(['status' => 'declined']);
        app(AgreementSteps::class)->resume();
        $this->assertSame('DECLINED', $a->fresh()->status);

        [$b, $conversation] = $this->agreed();
        $this->work();
        $this->travel(21)->days();
        app(AgreementSteps::class)->resume();
        $b->refresh();
        $this->assertSame('EXPIRED', $b->status);
        $this->assertSame('voided', $odsign->envelopes[OdsignEnvelope::admin()->findOrFail($b->envelopeId)->odsignId]['status']);
        $this->assertSame('expirado', $this->ok('fl_situacao_acordo', ['acordo_id' => $b->id], $conversation)['situacao']);
        $this->assertSame([$a->id => 'acordo_recusado', $b->id => 'acordo_expirado'], AgreementEvent::admin()->where('tenantId', $a->tenantId)->orderBy('createdAt')->get()->mapWithKeys(static fn ($e) => [$e->payload['acordo_id'] => $e->event])->all());
    }

    public function test_configuracao_incompleta_ou_chave_geral_desligada_nao_criam_nada(): void
    {
        $this->ready();
        $conversation = $this->identified();
        $args = ['processo_id' => $this->matter->id, 'parcelas' => self::installments(3, 18000), 'liberar_bloqueado' => false];
        $this->settings->update(['titleItemId' => null]);
        $this->refused('INDISPONIVEL', 'fl_preparar_acordo', $args, $conversation);
        $this->settings->update(['writesEnabled' => false]);
        $this->refused('INDISPONIVEL', 'fl_preparar_acordo', $args, $conversation);
    }

    public function test_valores_por_extenso(): void
    {
        $this->assertSame(['quinhentos e quarenta reais', 'um real e um centavo', 'mil duzentos e trinta e quatro reais e cinquenta e seis centavos'], array_map(AgreementDocument::words(...), [54000, 101, 123456]));
    }
}
