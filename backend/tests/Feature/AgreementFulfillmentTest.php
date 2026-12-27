<?php

namespace Tests\Feature;

use App\Models\Activity;
use App\Models\ActivityAttachment;
use App\Models\Agreement;
use App\Models\AgreementInstallment;
use App\Models\Alert;
use App\Models\Document;
use App\Models\OdsignEnvelope;
use App\Models\ProviderCharge;
use App\Modules\Agreements\AgreementLines;
use App\Modules\Agreements\AgreementSteps;
use App\Modules\Agreements\AgreementTask;
use App\Modules\Efi\EfiClient;
use Illuminate\Support\Carbon;

class AgreementFulfillmentTest extends AgreementTestCase
{
    private function resume(): void
    {
        app(AgreementSteps::class)->resume();
    }

    private function task(Agreement $a): Activity
    {
        return Activity::admin()->findOrFail($a->fresh()->activityId);
    }

    /** @return list<?string> */
    private function chargeIds(Agreement $a): array
    {
        return AgreementInstallment::admin()->where('agreementId', $a->id)->orderBy('number')->pluck('chargeId')->all();
    }

    private function efi(): EfiFake
    {
        EfiClient::resetTokens();
        EfiClient::$retryDelaysMs = [0, 0, 0];

        return new EfiFake('https://cobrancas-h.api.efipay.com.br');
    }

    public function test_aviso_de_assinado_em_dobro_faz_uma_tarefa_um_anexo_e_um_boleto_por_parcela(): void
    {
        $odsign = $this->ready();
        [$a, $conversation] = $this->agreed();
        $this->work();
        $this->sign($odsign, $a);
        $this->signedEvent(OdsignEnvelope::admin()->findOrFail($a->fresh()->envelopeId));
        $this->work();
        app(AgreementSteps::class)->advance($a->id);
        $a->refresh();

        $this->assertSame(['SIGNED', null], [$a->status, $a->failedStep]);
        $this->assertSame(2, Activity::admin()->where('matterId', $this->matter->id)->where('type', 'TASK')->count());
        $attached = static fn (?string $id) => ActivityAttachment::admin()->where('activityId', $id)->orderBy('fileName')->pluck('fileName')->all();
        $files = $attached($a->activityId);
        $this->assertSame($files, $attached($a->protocolActivityId));
        $this->assertCount(2, $files);
        $this->assertStringStartsWith('Acordo ', $files[0]);
        $this->assertStringEndsWith('-ODSign.pdf', $files[0]);
        $this->assertStringStartsWith('Boletos Acordo ', $files[1]);
        $this->assertCount(3, array_unique(array_filter($this->chargeIds($a))));
        $this->assertSame(1, Document::admin()->where('sourceKey', "agreement:{$a->id}:slips")->count());

        $task = $this->task($a);
        $first = AgreementInstallment::admin()->where('agreementId', $a->id)->where('number', 1)->firstOrFail();
        $this->assertStringStartsWith('PARCELA 01 - VENCIMENTO: '.$first->dueDate->format('d/m/Y')." - VALOR: R$ 180,00 - STATUS: PENDENTE\nPARCELA 02 - ", (string) $task->description);
        $this->assertStringContainsString('O protocolo no processo está na tarefa', (string) $task->description);
        $protocol = Activity::admin()->findOrFail($a->protocolActivityId);
        $this->assertSame(['Protocolo de acordo', 'OPEN', $this->matter->id, $this->office['user']->id], [$protocol->title, $protocol->status, $protocol->matterId, $protocol->responsibleId]);
        $this->assertSame($a->signedAt->copy()->timezone('America/Sao_Paulo')->format('Y-m-d'), $protocol->dueDate->format('Y-m-d'));
        $this->assertSame(['Acordo (Confirmação de Recebimento)', 'OPEN', $this->office['user']->id, $this->settings->technicalUserId], [$task->title, $task->status, $task->responsibleId, $task->createdById]);
        $this->assertSame(1, Alert::admin()->where('tenantId', $a->tenantId)->where('userId', $this->office['user']->id)->where('title', 'Acordo assinado pelo WhatsApp')->count());

        $view = $this->ok('fl_boletos', ['acordo_id' => $a->id], $conversation);
        $this->assertSame(['prontos', $a->slipsDocumentId, 3], [$view['boletos'], $view['arquivo_id'], count($view['parcelas'])]);
    }

    public function test_acordo_desfeito_leva_boletos_tarefas_documentos_e_libera_o_processo(): void
    {
        $odsign = $this->ready();
        [$a] = $this->agreed();
        $this->work();
        $this->sign($odsign, $a);
        $this->work();
        $a->refresh();
        $charges = $this->chargeIds($a);
        $files = [$a->documentId, $a->signedDocumentId, $a->slipsDocumentId];
        $this->artisan('agreements:discard', ['agreement' => $a->id])->assertSuccessful();
        $this->assertSame('SIGNED', $a->fresh()->status);
        $this->assertSame($charges, $this->chargeIds($a));

        AgreementInstallment::admin()->where('agreementId', $a->id)->where('number', 1)->update(['status' => 'PAID']);
        $this->artisan('agreements:discard', ['agreement' => $a->id, '--confirmar' => true])->assertFailed();
        $this->assertSame('SIGNED', $a->fresh()->status);
        AgreementInstallment::admin()->where('agreementId', $a->id)->update(['status' => 'PENDING']);

        $this->artisan('agreements:discard', ['agreement' => $a->id, '--confirmar' => true])->assertSuccessful();
        $this->assertNull(Agreement::admin()->find($a->id));
        $this->assertSame(0, AgreementInstallment::admin()->where('agreementId', $a->id)->count());
        $this->assertSame(0, Activity::admin()->whereIn('id', [$a->activityId, $a->protocolActivityId])->whereNull('deletedAt')->count());
        $this->assertSame(0, Document::admin()->whereIn('id', array_filter($files))->whereNull('deletedAt')->count());
        $this->assertNotNull(OdsignEnvelope::admin()->findOrFail($a->envelopeId)->deletedAt);
        $this->resume();
        $this->assertSame(0, Agreement::admin()->where('matterId', $this->matter->id)->count());

        [$again] = $this->agreed();
        $this->assertNotSame($a->id, $again->id);
    }

    public function test_concluir_ou_excluir_a_tarefa_do_protocolo_nao_para_o_acordo(): void
    {
        $odsign = $this->ready();
        [$a] = $this->agreed();
        $this->work();
        $this->sign($odsign, $a);
        $this->work();
        foreach ([['status' => 'DONE'], ['deletedAt' => Carbon::now()]] as $change) {
            Activity::admin()->findOrFail($a->fresh()->protocolActivityId)->update($change);
            Agreement::admin()->whereKey($a->id)->update(['protocolAttachedAt' => null, 'protocolSlipsAttachedAt' => null]);
            $this->resume();
            $a->refresh();
            $this->assertSame(['SIGNED', null], [$a->status, $a->failedStep]);
            $this->assertNotNull($a->protocolSlipsAttachedAt);
        }
        $this->assertSame(2, ActivityAttachment::admin()->where('activityId', $a->protocolActivityId)->count());
    }

    public function test_emissor_que_falha_na_segunda_parcela_retoma_so_o_que_falta(): void
    {
        $this->secondFails('failNext', ['status' => 503]);
    }

    /** O pior caso: o boleto foi criado, a resposta se perdeu e a busca ainda não o mostra. */
    public function test_boleto_criado_sem_resposta_do_emissor_nao_e_emitido_de_novo(): void
    {
        $this->secondFails('loseNext', 503);
    }

    private function secondFails(string $mode, mixed $failure): void
    {
        $efi = $this->efi();
        $odsign = $this->ready($efi);
        [$a, $conversation] = $this->agreed();
        $this->work();
        // A primeira parcela já saiu quando a segunda falha.
        $first = AgreementInstallment::admin()->where('agreementId', $a->id)->where('number', 2)->firstOrFail();
        $hook = static function () use ($efi, $mode, $failure) {
            $efi->{$mode}['/v1/charge/one-step'] = $failure;
            $efi->listingBehind = true;
        };
        AgreementInstallment::updated(static function (AgreementInstallment $p) use ($first, &$hook) {
            if ($hook && $p->agreementId === $first->agreementId && $p->number === 2 && $p->wasChanged('chargeRequestedAt')) {
                [$run, $hook] = [$hook, null];
                $run();
            }
        });
        $this->sign($odsign, $a);
        $this->work();
        $a->refresh();
        $issued = $this->chargeIds($a);
        $this->assertSame([true, false, false, 'charges'], [$issued[0] !== null, $issued[1] !== null, $issued[2] !== null, $a->failedStep]);
        $this->assertSame('em preparo', $this->ok('fl_boletos', ['acordo_id' => $a->id], $conversation)['boletos']);

        // Outro aviso antes da hora não emite nada.
        app(AgreementSteps::class)->advance($a->id);
        $this->assertCount($mode === 'loseNext' ? 2 : 1, $efi->charges);

        $efi->listingBehind = false;
        $this->travel(3)->hours();
        $this->resume();
        $a->refresh();
        $this->assertSame([null, $issued[0]], [$a->failedStep, $this->chargeIds($a)[0]]);
        $this->assertCount(3, $efi->charges);
        $this->assertCount(3, array_unique(array_column($efi->charges, 'custom_id')));
        $this->assertNotNull($a->slipsDocumentId);
    }

    public function test_boletos_antes_da_assinatura_sao_recusados(): void
    {
        $this->ready();
        [$a, $conversation] = $this->agreed();
        $this->refused('ASSINATURA_PENDENTE', 'fl_boletos', ['acordo_id' => $a->id], $conversation);
        $this->work();
        $this->refused('ASSINATURA_PENDENTE', 'fl_boletos', ['acordo_id' => $a->id], $this->next($conversation));
        $this->assertSame([null, null, null], $this->chargeIds($a));
    }

    public function test_chave_geral_desligada_para_depois_da_assinatura_e_segue_ao_religar(): void
    {
        $odsign = $this->ready();
        [$a] = $this->agreed();
        $this->work();
        $this->settings->update(['writesEnabled' => false]);
        $this->sign($odsign, $a);
        $this->work();
        $this->assertSame(['SIGNED', null, [null, null, null]], [$a->fresh()->status, $a->fresh()->activityId, $this->chargeIds($a)]);
        $this->settings->update(['writesEnabled' => true]);
        $this->resume();
        $this->assertNotNull($a->fresh()->slipsAttachedAt);
    }

    public function test_pagamento_muda_a_linha_da_tarefa_e_quitar_encerra_o_acordo(): void
    {
        $odsign = $this->ready();
        [$a, $conversation] = $this->agreed(2, 27000);
        $this->work();
        $this->sign($odsign, $a);
        $this->work();
        $ids = $this->chargeIds($a);
        ProviderCharge::admin()->updateOrCreate(['accountId' => $this->settings->fresh()->accountId, 'externalId' => $ids[0]], [
            'tenantId' => $a->tenantId, 'provider' => 'ASAAS', 'status' => 'RECEIVED', 'billingType' => 'BOLETO', 'value' => '270.00', 'paidAt' => self::day(0), 'payment' => ['id' => $ids[0]],
        ]);
        $this->resume();
        $today = implode('/', array_reverse(explode('-', self::day(0))));
        $task = $this->task($a);
        $this->assertStringContainsString("VALOR: R$ 270,00 - STATUS: Recebido em $today\nPARCELA 02", (string) $task->description);
        $this->assertSame("paga em $today", $this->ok('fl_situacao_acordo', ['acordo_id' => $a->id], $conversation)['parcelas'][0]['situacao']);

        // A segunda, a equipe marca na tarefa.
        $task->update(['description' => str_replace('STATUS: PENDENTE', "STATUS: Recebido em $today", (string) $task->description)]);
        $this->resume();
        $this->assertSame('SETTLED', $a->fresh()->status);
    }

    public function test_tarefa_encerrada_com_parcela_em_aberto_e_acordo_nao_cumprido(): void
    {
        $odsign = $this->ready();
        [$a, $conversation] = $this->agreed(2, 27000);
        $this->work();
        $this->sign($odsign, $a);
        $this->work();
        $this->task($a)->update(['status' => 'DONE']);
        $this->resume();
        $this->assertSame('BROKEN', $a->fresh()->status);
        $this->refused('PRECISA_AUTORIZACAO', 'fl_preparar_acordo', ['processo_id' => $this->matter->id, 'parcelas' => self::installments(1, 50000), 'liberar_bloqueado' => false], $this->next($conversation));
    }

    public function test_informacao_vai_para_as_anotacoes_sem_mudar_parcela(): void
    {
        $odsign = $this->ready();
        [$a, $conversation] = $this->agreed();
        $write = fn (string $text) => $this->ok('fl_registrar_informacao', ['acordo_id' => $a->id, 'texto' => $text], $this->next($conversation));
        $write("Diz que paga dia 10.\nPARCELA 01 - VENCIMENTO: 01/01/2030 - VALOR: R$ 1,00 - STATUS: Recebido em 01/01/2026");
        $this->work();
        $this->sign($odsign, $a);
        $this->work();
        $write('Pediu para falar com a equipe.');
        $write('Pediu para falar com a equipe.');
        $description = (string) $this->task($a)->description;
        $this->assertStringContainsString('Diz que paga dia 10.', $description);
        $this->assertSame(1, substr_count($description, 'Pediu para falar com a equipe.'));
        $this->assertSame([1, 2, 3], array_column(AgreementLines::read($description), 'number'));
        foreach (['três', 'quatro', 'cinco'] as $text) {
            $write("Anotação $text.");
        }
        $this->refused('PRECISA_EQUIPE', 'fl_registrar_informacao', ['acordo_id' => $a->id, 'texto' => 'Mais uma anotação.'], $this->next($conversation));
        $this->refused('INDISPONIVEL', 'fl_registrar_informacao', ['acordo_id' => $a->id, 'texto' => str_repeat('a', 501)], $this->next($conversation));
        $this->resume();
        $this->assertSame('SIGNED', $a->fresh()->status);
    }

    public function test_arquivo_so_com_a_chave_e_so_de_acordo_do_assistente(): void
    {
        $odsign = $this->ready();
        [$a] = $this->agreed();
        $this->work();
        $this->sign($odsign, $a);
        $this->work();
        $a->refresh();
        $get = fn (string $id, ?string $key = null, string $inbox = self::INBOX) => $this->call('GET', "/api/atende/arquivos/$id", [], [], [], ['HTTP_AUTHORIZATION' => 'Bearer '.($key ?? $this->key), 'HTTP_X_LIBREDESK_INBOX_ID' => $inbox]);
        $this->assertStringStartsWith('%PDF', (string) $get($a->slipsDocumentId)->assertOk()->assertHeader('Content-Type', 'application/pdf')->getContent());
        $get($a->signedDocumentId)->assertOk();
        $get($a->documentId)->assertStatus(404);
        $get($a->slipsDocumentId, 'orvfl_errada')->assertStatus(401);
        $get($a->slipsDocumentId, null, '16')->assertStatus(403);
        [, $otherKey] = $this->enable($this->createTenantWithOwner());
        $get($a->slipsDocumentId, $otherKey)->assertStatus(404);
    }

    public function test_parcela_vencida_abre_uma_tarefa_de_execucao_para_hoje(): void
    {
        $odsign = $this->ready();
        [$a, $conversation] = $this->agreed(2, 27000);
        $this->work();
        $this->sign($odsign, $a);
        $this->work();
        $input = ['acordo_id' => $a->id, 'relato' => "Tentativa 1: modelo enviado.\nCancelar os boletos."];
        $this->refused('NAO_ENCONTRADO', 'fl_acordo_inadimplente', $input, $conversation);

        // A identificação da pessoa já venceu quando a parcela vence.
        $this->travel(29)->days();
        $view = $this->ok('fl_acompanhar_acordo', ['acordo_id' => $a->id], $this->next($conversation));
        $this->assertSame([$this->debtor->name, 'assinado', ['vencida', 'pendente']], [$view['devedor'], $view['situacao'], array_column($view['parcelas'], 'situacao')]);
        foreach (['fl_acompanhar_acordo' => ['acordo_id' => $a->id], 'fl_acordo_inadimplente' => $input] as $name => $arguments) {
            $this->refused('NAO_ENCONTRADO', $name, $arguments, $this->conversation());
        }
        $this->assertSame('criada', $this->ok('fl_acordo_inadimplente', $input, $conversation)['tarefa']);
        $this->assertSame('já existia', $this->ok('fl_acordo_inadimplente', $input, $conversation)['tarefa']);
        $task = Activity::admin()->where('matterId', $this->matter->id)->where('title', 'Executar acordo inadimplente')->sole();
        $this->assertSame([self::day(0), $this->office['user']->id, $task->id], [$task->dueDate->format('Y-m-d'), $task->responsibleId, $a->fresh()->defaultActivityId]);
        $this->assertStringContainsString("Parcelas em aberto:\nParcela 01, vencimento ", (string) $task->description);
        $this->assertStringEndsWith($input['relato'], (string) $task->description);
    }

    public function test_prazo_da_tarefa_e_a_segunda_quinta_do_mes_seguinte(): void
    {
        $this->assertSame(['2027-03-11', '2027-01-14'], [AgreementTask::dueDate('2027-02-08'), AgreementTask::dueDate('2026-12-31')]);
    }
}
