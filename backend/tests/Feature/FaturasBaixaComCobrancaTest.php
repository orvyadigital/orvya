<?php

namespace Tests\Feature;

use App\Models\Alert;
use App\Models\FinancialAccount;
use App\Models\FinancialEntry;
use App\Models\Honorary;
use Tests\TestCase;

/** Baixa manual e reabertura de fatura com boleto/PIX emitido no provedor. */
class FaturasBaixaComCobrancaTest extends TestCase
{
    use FaturasFixtures;

    public function test_marcar_paga_com_boleto_em_aberto_exige_decidir_e_cancela_a_cobranca_junto(): void
    {
        $s = $this->officeWithBill();
        $this->issueCharge($s);
        $url = "/financial/bills/{$s['bill']['id']}/mark-paid";
        $refused = $s['client']->post($url, ['date' => self::today()]);
        $refused->assertStatus(409)->assertJsonPath('error.code', 'BILL_HAS_CHARGE');
        $this->assertSame(['OPEN', 'PENDING'], [$this->billOf($s)->status, $this->billOf($s)->chargeStatus]);

        $s['client']->post($url, ['date' => self::today(), 'cancelCharge' => true])->assertOk()->assertJsonPath('status', 'PAID')->assertJsonPath('chargeStatus', 'CANCELED');
        $this->assertSame('CANCELED', FinancialEntry::admin()->find($s['bill']['entryId'])->chargeStatus);
        // Cancelada a cobrança, a fatura reaberta aceita outra.
        $s['client']->post("/financial/bills/{$s['bill']['id']}/reopen")->assertOk()->assertJsonPath('status', 'OPEN');
        $this->issueCharge($s);
        $this->assertSame('PENDING', $this->billOf($s)->chargeStatus);
    }

    public function test_falha_ao_cancelar_a_cobranca_nao_da_a_baixa_e_a_pessoa_pode_marcar_mesmo_assim(): void
    {
        $s = $this->officeWithBill();
        $this->issueCharge($s);
        FinancialAccount::admin()->where('id', $s['defaultAccount']['id'])->update(['chargeEnabled' => false]);
        $url = "/financial/bills/{$s['bill']['id']}/mark-paid";
        $failed = $s['client']->post($url, ['date' => self::today(), 'cancelCharge' => true]);
        $failed->assertStatus(409)->assertJsonPath('error.code', 'BILL_CHARGE_CANCEL_FAILED');
        // A baixa não saiu, e o motivo dado pela cobrança vem junto.
        $this->assertMatchesRegularExpression('/não pôde ser cancelada\. \S.{20,}/u', $failed->json('error.message'));
        $this->assertSame('OPEN', $this->billOf($s)->status);
        $s['client']->post($url, ['date' => self::today(), 'cancelCharge' => false])->assertOk()->assertJsonPath('status', 'PAID')->assertJsonPath('chargeStatus', 'PENDING');
    }

    public function test_conta_que_perdeu_o_provedor_da_cobranca_aceita_a_baixa_sem_decidir_sobre_ela(): void
    {
        // Sem credencial ou com outro provedor, a cobrança não se cancela por aqui: exigir isso deixaria a fatura sem saída.
        $detach = [
            'sem credencial' => fn (array $s) => $s['client']->del("/financial/accounts/{$s['defaultAccount']['id']}/asaas")->assertSuccessful(),
            'outro provedor' => fn (array $s) => FinancialAccount::admin()->where('id', $s['defaultAccount']['id'])->update(['chargeProvider' => 'EFI']),
        ];
        foreach ($detach as $case => $run) {
            foreach ([false, true] as $otherAccount) {
                $s = $this->officeWithBill();
                $this->issueCharge($s);
                $run($s);
                $account = $otherAccount ? $this->secondAccount($s)->id : null;
                $paid = $s['client']->post("/financial/bills/{$s['bill']['id']}/mark-paid", ['date' => self::today()] + ($account ? ['accountId' => $account] : []));
                $this->assertSame([200, 'PAID', 'PENDING'], [$paid->getStatusCode(), $paid->json('status'), $paid->json('chargeStatus')], $case);
                $this->assertSame($account ?? $s['defaultAccount']['id'], FinancialEntry::admin()->find($s['bill']['entryId'])->accountId, $case);
            }
        }
    }

    public function test_conta_invalida_e_recusada_antes_de_cancelar_a_cobranca(): void
    {
        $s = $this->officeWithBill();
        $this->issueCharge($s);
        $s['client']->post("/financial/bills/{$s['bill']['id']}/mark-paid", ['date' => self::today(), 'accountId' => 'inexistente', 'cancelCharge' => true])->assertStatus(422);
        $this->assertSame('PENDING', $this->billOf($s)->chargeStatus);
    }

    public function test_fatura_de_conta_desativada_pode_ser_paga_na_conta_que_ja_tem(): void
    {
        $s = $this->officeWithBill();
        $other = $this->secondAccount($s)->id;
        FinancialAccount::admin()->where('tenantId', $s['tenant']->id)->update(['isActive' => false]);
        $pay = static fn (string $account) => $s['client']->post("/financial/bills/{$s['bill']['id']}/mark-paid", ['date' => self::today(), 'accountId' => $account]);
        $pay($other)->assertStatus(422);
        // A tela manda a conta do lançamento quando ninguém a troca.
        $pay($s['defaultAccount']['id'])->assertOk()->assertJsonPath('status', 'PAID');
    }

    public function test_pagamento_confirmado_pelo_provedor_nao_se_desfaz_a_mao(): void
    {
        $s = $this->officeWithBill();
        $pay = $this->issueCharge($s);
        $this->providerEvent($s, 'PAYMENT_RECEIVED', $pay);
        $this->assertSame('PAID', $this->billOf($s)->status);
        $reopen = $s['client']->post("/financial/bills/{$s['bill']['id']}/reopen");
        $reopen->assertStatus(409)->assertJsonPath('error.code', 'BILL_PAID_BY_CHARGE');
        $this->assertStringContainsString('estorno', $reopen->json('error.message'));
        $s['client']->post("/financial/entries/{$s['bill']['entryId']}/unsettle")->assertStatus(409);
        $this->assertSame('PAID', $this->billOf($s)->status);
        // O estorno confirmado no provedor é o que reabre, e a fatura pode ser cancelada.
        $this->providerEvent($s, 'PAYMENT_REFUNDED', $pay);
        $this->assertSame('OPEN', $this->billOf($s)->status);
        $s['client']->post("/financial/bills/{$s['bill']['id']}/cancel")->assertOk()->assertJsonPath('status', 'CANCELED');
    }

    public function test_estorno_do_boleto_de_fatura_ja_recebida_por_fora_mantem_a_baixa_anterior(): void
    {
        $s = $this->officeWithBill();
        $pay = $this->issueCharge($s);
        $url = "/financial/bills/{$s['bill']['id']}";
        $day = gmdate('Y-m-d', (int) strtotime(self::today().' -3 days'));
        $s['client']->post("$url/mark-paid", ['date' => $day, 'cancelCharge' => false])->assertOk();
        $state = function () use ($s): array {
            [$bill, $entry] = [$this->billOf($s), FinancialEntry::admin()->findOrFail($s['bill']['entryId'])];

            return [$bill->status, $bill->chargeStatus, $bill->paidAt?->format('Y-m-d'), $entry->settled, $entry->settledAt?->format('Y-m-d'), $entry->chargePaidValue, Honorary::admin()->find($s['hons'][0]['id'])->status];
        };
        // Recebimento marcado e desfeito no provedor: a baixa de antes volta, com a data dela.
        $this->providerEvent($s, 'PAYMENT_RECEIVED', $pay, ['status' => 'RECEIVED_IN_CASH']);
        $this->assertSame(['PAID', 'RECEIVED_IN_CASH', self::today(), true, self::today(), '938.5', 'RECEIVED'], $state());
        $this->providerEvent($s, 'PAYMENT_RECEIVED_IN_CASH_UNDONE', $pay, ['status' => 'PENDING']);
        $this->assertSame(['PAID', 'PENDING', $day, true, $day, null, 'RECEIVED'], $state());

        // O cliente também pagou o boleto, e o escritório devolveu esse segundo pagamento.
        $this->providerEvent($s, 'PAYMENT_RECEIVED', $pay);
        $this->providerEvent($s, 'PAYMENT_REFUNDED', $pay);
        $this->assertSame(['PAID', 'REFUNDED', $day, true, $day, null, 'RECEIVED'], $state());
        $notice = Alert::admin()->where('tenantId', $s['tenant']->id)->where('title', 'like', 'Pagamento estornado%')->sole();
        $this->assertStringContainsString('continua paga pela baixa dada à mão em '.date('d/m/Y', (int) strtotime($day)), (string) $notice->body);
        $s['client']->post("$url/reopen")->assertOk()->assertJsonPath('status', 'OPEN');
    }

    public function test_estorno_reabre_a_fatura_quando_a_baixa_a_mao_ja_tinha_sido_desfeita(): void
    {
        $s = $this->officeWithBill();
        $pay = $this->issueCharge($s);
        $url = "/financial/bills/{$s['bill']['id']}";
        $s['client']->post("$url/mark-paid", ['date' => self::today(), 'cancelCharge' => false])->assertOk();
        $this->providerEvent($s, 'PAYMENT_RECEIVED', $pay, ['status' => 'RECEIVED_IN_CASH']);
        $this->providerEvent($s, 'PAYMENT_RECEIVED_IN_CASH_UNDONE', $pay, ['status' => 'PENDING']);
        $s['client']->post("$url/reopen")->assertOk();
        $this->providerEvent($s, 'PAYMENT_RECEIVED', $pay);
        $this->providerEvent($s, 'PAYMENT_REFUNDED', $pay);
        $this->assertSame(['OPEN', 'REFUNDED', null], [$this->billOf($s)->status, $this->billOf($s)->chargeStatus, $this->billOf($s)->paidAt]);
    }

    public function test_recuperada_contestada_ou_em_estorno_tambem_nao_se_desfaz_a_mao(): void
    {
        $s = $this->officeWithBill();
        $pay = $this->issueCharge($s);
        $this->providerEvent($s, 'PAYMENT_RECEIVED', $pay);
        $url = "/financial/bills/{$s['bill']['id']}";
        foreach (['DUNNING_RECEIVED', 'CHARGEBACK_REQUESTED', 'CHARGEBACK_DISPUTE', 'AWAITING_CHARGEBACK_REVERSAL', 'REFUND_REQUESTED', 'REFUND_IN_PROGRESS'] as $status) {
            $this->billOf($s)->update(['status' => 'PAID', 'chargeStatus' => $status]);
            $this->assertSame([409, 'BILL_PAID_BY_CHARGE'], [($r = $s['client']->post("$url/reopen"))->getStatusCode(), $r->json('error.code')], $status);
            // Já reaberta à mão antes desta trava: a mensagem não manda cancelar uma cobrança paga, e a baixa continua possível.
            $this->billOf($s)->update(['status' => 'OPEN', 'paidAt' => null]);
            $this->assertStringContainsString('já foi paga', (string) $s['client']->post("$url/cancel")->json('error.message'), $status);
            $s['client']->post("$url/mark-paid", ['date' => self::today()])->assertOk()->assertJsonPath('status', 'PAID');
        }
    }

    public function test_fatura_ja_reaberta_com_cobranca_recebida_tem_saida_e_mensagem_certa(): void
    {
        $s = $this->officeWithBill();
        $pay = $this->issueCharge($s);
        $this->providerEvent($s, 'PAYMENT_RECEIVED', $pay);
        // Estado deixado por versões anteriores: pagamento desfeito à mão com a cobrança recebida.
        $this->billOf($s)->update(['status' => 'OPEN', 'paidAt' => null]);
        $cancel = $s['client']->post("/financial/bills/{$s['bill']['id']}/cancel");
        $cancel->assertStatus(409)->assertJsonPath('error.code', 'BILL_HAS_CHARGE');
        $this->assertStringContainsString('já foi paga', $cancel->json('error.message'));
        $s['client']->post("/financial/bills/{$s['bill']['id']}/mark-paid", ['date' => self::today()])->assertOk()->assertJsonPath('status', 'PAID');
    }

    public function test_reabrir_devolve_a_conta_trocada_na_baixa_e_o_boleto_continua_sendo_reconhecido(): void
    {
        $s = $this->officeWithBill();
        $other = $this->secondAccount($s);
        $entry = fn () => FinancialEntry::admin()->find($s['bill']['entryId']);
        $url = "/financial/bills/{$s['bill']['id']}";
        // Sem cobrança: a baixa muda a conta e a reabertura a devolve.
        $s['client']->post("$url/mark-paid", ['date' => self::today(), 'accountId' => $other->id])->assertOk();
        $this->assertSame($other->id, $entry()->accountId);
        $s['client']->post("$url/reopen")->assertOk();
        $this->assertSame($s['defaultAccount']['id'], $entry()->accountId);

        // Com cobrança viva, a baixa em outra conta faria o pagamento do boleto ser ignorado.
        $pay = $this->issueCharge($s);
        $s['client']->post("$url/mark-paid", ['date' => self::today(), 'accountId' => $other->id, 'cancelCharge' => false])
            ->assertStatus(422)->assertJsonPath('error.details.fieldErrors.0.path', 'accountId');
        $s['client']->post("$url/mark-paid", ['date' => self::today(), 'cancelCharge' => false])->assertOk();
        $s['client']->post("$url/reopen")->assertOk();
        $this->providerEvent($s, 'PAYMENT_RECEIVED', $pay);
        $this->assertSame(['PAID', 'RECEIVED'], [$this->billOf($s)->status, $this->billOf($s)->chargeStatus]);
    }

    public function test_reabrir_mantem_a_conta_escolhida_depois_da_baixa(): void
    {
        $s = $this->officeWithBill();
        $a = $this->secondAccount($s);
        $b = $this->secondAccount($s);
        $url = "/financial/bills/{$s['bill']['id']}";
        $s['client']->post("$url/mark-paid", ['date' => self::today(), 'accountId' => $a->id])->assertOk();
        FinancialEntry::admin()->where('id', $s['bill']['entryId'])->update(['accountId' => $b->id]);
        $s['client']->post("$url/reopen")->assertOk();
        $this->assertSame($b->id, FinancialEntry::admin()->find($s['bill']['entryId'])->accountId);
    }
}
