<?php

namespace Tests\Feature;

use App\Models\OutboundMessage;
use App\Models\PlatformInvoice;
use App\Models\Tenant;
use App\Modules\Subscription\BillingUtil as B;
use App\Modules\Superadmin\OverviewService;
use Tests\TestCase;

require_once __DIR__.'/FaturaPlataformaFixtures.php';

/** Recebimento em dinheiro: aviso só quando pedido, valor recebido e desfazer. */
class FaturaPlataformaDinheiroTest extends TestCase
{
    use FaturaPlataformaFixtures;

    public function test_receber_em_dinheiro_so_avisa_quando_pedido_e_com_o_valor_recebido(): void
    {
        foreach ([false, true] as $avisa) {
            $t = $this->ativo();
            $inv = $this->renovacao($t);
            OutboundMessage::admin()->where('tenantId', $t['tenant']->id)->delete();
            $r = $t['sa']['client']->post("/superadmin/invoices/{$inv->id}/receive-in-cash", ['paymentDate' => B::todaySP(), 'value' => '100.00', 'notifyCustomer' => $avisa]);
            $r->assertOk();
            $this->assertSame(['RECEIVED_IN_CASH', '219.00', '100.00'], [$r->json('status'), $r->json('value'), $r->json('receivedValue')]);
            // O provedor também manda o aviso dele, que não pode desfazer a escolha.
            $this->evento($this->gateway()->getPayment($inv->asaasPaymentId), 'PAYMENT_RECEIVED');
            $mail = OutboundMessage::admin()->where('tenantId', $t['tenant']->id)->where('template', 'invoice-paid')->get();
            $this->assertCount($avisa ? 1 : 0, $mail);
            if ($avisa) {
                $texto = str_replace("\u{A0}", ' ', (string) $mail[0]->payload['text']);
                $this->assertStringContainsString('R$ 100,00', $texto);
                $this->assertStringNotContainsString('pelo provedor', $texto);
            }
            $lista = $t['sa']['client']->get("/superadmin/invoices?tenantId={$t['tenant']->id}&status=RECEIVED_IN_CASH");
            $this->assertSame('100.00', $lista->json('totals.paid'));
            $this->assertNull($t['sa']['client']->post("/superadmin/invoices/{$inv->id}/undo-receive-in-cash")->json('receivedValue'));
        }
    }

    /** O recebido do mês é o que entrou, e o mesmo no resumo, nas métricas e no painel. */
    public function test_recebido_do_mes_usa_o_valor_recebido_e_desconta_o_estorno(): void
    {
        $t = $this->ativo();
        $inv = $this->renovacao($t);
        $sa = $t['sa']['client'];
        $mes = static function () use ($sa): array {
            OverviewService::forgetDashboard();

            return [
                'resumo' => (float) $sa->get('/superadmin/billing/summary')->assertOk()->json('receivedMonth'),
                'métricas' => (float) $sa->get('/superadmin/billing/metrics')->assertOk()->json('current.receivedValue'),
                'painel' => (float) $sa->get('/superadmin/dashboard')->assertOk()->json('kpis.receivedMonth'),
            ];
        };
        $antes = $mes();
        $sa->post("/superadmin/invoices/{$inv->id}/receive-in-cash", ['paymentDate' => B::todaySP(), 'value' => '200.00', 'notifyCustomer' => false])->assertOk();
        foreach ($mes() as $onde => $valor) {
            $this->assertEqualsWithDelta(200.0, $valor - $antes[$onde], 0.001, $onde);
        }
        $this->fatura($t['first'])->update(['refundedValue' => '100.00']);
        foreach ($mes() as $onde => $valor) {
            $this->assertEqualsWithDelta(100.0, $valor - $antes[$onde], 0.001, $onde);
        }
        // O escritório excluído depois não leva embora o dinheiro que já entrou.
        Tenant::admin()->where('id', $t['tenant']->id)->update(['deletedAt' => now()]);
        foreach ($mes() as $onde => $valor) {
            $this->assertEqualsWithDelta(100.0, $valor - $antes[$onde], 0.001, $onde);
        }
        OverviewService::forgetDashboard();
    }

    /** Cobrança excluída no painel do provedor e restaurada lá: a fatura volta a valer, sem a data do cancelamento. */
    public function test_fatura_restaurada_no_provedor_perde_a_data_do_cancelamento(): void
    {
        $t = $this->ativo();
        $inv = $this->renovacao($t);
        $remota = $this->gateway()->getPayment($inv->asaasPaymentId);
        $this->evento(['status' => 'DELETED', 'deleted' => true] + $remota, 'PAYMENT_DELETED');
        $this->assertSame('CANCELED', $inv->refresh()->status);
        $this->assertNotNull($inv->canceledAt);
        $this->evento($remota, 'PAYMENT_RESTORED');
        $this->assertSame(['PENDING', null], [$inv->refresh()->status, $inv->canceledAt]);
    }

    public function test_desfazer_o_recebimento_em_dinheiro_devolve_o_periodo(): void
    {
        $t = $this->ativo();
        $antes = [B::isoOf($this->sub($t)->currentPeriodStart), B::isoOf($this->sub($t)->currentPeriodEnd)];
        $inv = $this->renovacao($t);
        $sa = $t['sa']['client'];
        $sa->post("/superadmin/invoices/{$inv->id}/receive-in-cash", ['paymentDate' => B::todaySP(), 'value' => '219.00', 'notifyCustomer' => false])->assertOk();
        $this->assertNotSame($antes[1], B::isoOf($this->sub($t)->currentPeriodEnd));
        $sa->post("/superadmin/invoices/{$inv->id}/undo-receive-in-cash")->assertOk();
        $this->assertSame($antes, [B::isoOf($this->sub($t)->currentPeriodStart), B::isoOf($this->sub($t)->currentPeriodEnd)]);

        // Cancelar depois disso não cobra a renovação reaberta.
        $c = $t['client']->post('/subscription/cancel', ['reason' => 'Encerrando']);
        $this->assertSame($antes[1], substr((string) $c->json('cancelAt'), 0, 10));
        $this->assertSame('CANCELED', $this->fatura($inv->id)->status);
        $this->assertSame(0, PlatformInvoice::admin()->where('tenantId', $t['tenant']->id)->whereIn('status', B::OPEN_STATUSES)->count());
    }

    public function test_desfazer_uma_renovacao_antiga_nao_mexe_no_periodo_da_seguinte(): void
    {
        $t = $this->ativo();
        $sa = $t['sa']['client'];
        $primeira = $this->renovacao($t);
        $sa->post("/superadmin/invoices/{$primeira->id}/receive-in-cash", ['paymentDate' => B::todaySP(), 'value' => '219.00'])->assertOk();
        $this->pagar($this->gerarRenovacao($t, B::isoOf($this->sub($t)->currentPeriodEnd)));
        $fim = B::isoOf($this->sub($t)->currentPeriodEnd);
        $sa->post("/superadmin/invoices/{$primeira->id}/undo-receive-in-cash")->assertOk();
        $this->assertSame($fim, B::isoOf($this->sub($t)->currentPeriodEnd));
    }
}
