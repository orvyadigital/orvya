<?php

namespace Tests\Feature;

use App\Models\EmailInbound;
use App\Models\OutboundMessage;
use App\Modules\Email\InboxSync;
use App\Modules\Email\MailApiSettings;
use App\Modules\Email\Suppressions;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

/** Caixa de e-mail do Super Admin removida (08/12/2026): da caixa de envio, só as devoluções são tratadas. */
class EmailBounceSyncTest extends TestCase
{
    protected function tearDown(): void
    {
        app(MailApiSettings::class)->clear();
        parent::tearDown();
    }

    private function ligarCaixa(): void
    {
        $api = app(MailApiSettings::class);
        $api->update(['tokenEnc' => $api->enc('token-de-teste'), 'mailboxId' => 'caixa-1', 'address' => 'nao-responda@orvya.net', 'enabled' => true]);
    }

    private static function enviado(string $para): OutboundMessage
    {
        return OutboundMessage::admin()->create(['channel' => 'EMAIL', 'template' => 'generic', 'subject' => 'Aviso', 'payload' => ['html' => '<p>Olá</p>', 'text' => 'Olá'], 'to' => $para, 'status' => 'SENT', 'sentAt' => Carbon::now()->subHour(), 'attempts' => 1]);
    }

    private static function relatorio(string $recipient, string $original = ''): string
    {
        return implode("\r\n", [
            'From: mailer-daemon@hostinger.com', 'Subject: Undelivered Mail Returned to Sender',
            'Content-Type: multipart/report; report-type=delivery-status; boundary="b"', '', '--b',
            'Content-Type: message/delivery-status', '', 'Reporting-MTA: dns; hostinger.com', '',
            "Final-Recipient: rfc822; $recipient", 'Action: failed', 'Status: 5.1.1', 'Diagnostic-Code: smtp; 550 5.1.1 User unknown', '',
            ...($original !== '' ? ['--b', 'Content-Type: text/rfc822-headers', '', "Message-ID: <$original>", ''] : []), '--b--',
        ]);
    }

    /** @return array<string, mixed> */
    private static function aviso(int $uid, string $run): array
    {
        return ['uid' => $uid, 'messageId' => "<devolucao-$uid-$run@hostinger.com>", 'from' => ['name' => '', 'address' => 'mailer-daemon@hostinger.com'], 'to' => [['address' => 'nao-responda@orvya.net']], 'subject' => 'Undelivered Mail Returned to Sender', 'date' => '2026-12-08T12:00:00Z'];
    }

    /** Qualquer pessoa escreve para a caixa de envio: o relatório só vale para quem recebeu um e-mail nosso. */
    public function test_devolucao_so_bloqueia_com_um_envio_correspondente(): void
    {
        $this->ligarCaixa();
        $run = bin2hex(random_bytes(4));
        [$forjado, $recente, $provado] = ["forjado-$run@exemplo.com", "recente-$run@exemplo.com", "provado-$run@exemplo.com"];
        self::enviado($recente);
        $mensagem = self::enviado($provado);
        Http::fake([
            '*/messages/21/source' => Http::response(self::relatorio($forjado)),
            '*/messages/22/source' => Http::response(self::relatorio($recente)),
            '*/messages/23/source' => Http::response(self::relatorio($provado, "outbound-{$mensagem->id}@orvya.net")),
            '*/messages/2?' => Http::response(''),
            '*/folders/INBOX/messages?*' => Http::response(['data' => [self::aviso(23, $run), self::aviso(22, $run), self::aviso(21, $run)]]),
        ]);
        app(InboxSync::class)->run();

        $this->assertNull(Suppressions::activeFor($forjado), 'sem envio, não bloqueia');
        $this->assertNotNull(Suppressions::activeFor($recente)?->suppressedUntil, 'sem o número da mensagem, só por alguns dias');
        $semPrazo = Suppressions::activeFor($provado);
        $this->assertSame(['HARD_BOUNCE', null], [$semPrazo?->reason, $semPrazo?->suppressedUntil]);
    }

    public function test_mensagem_com_defeito_e_pulada_depois_de_cinco_leituras(): void
    {
        $this->ligarCaixa();
        $run = bin2hex(random_bytes(4));
        $recipient = "depois-$run@exemplo.com";
        self::enviado($recipient);
        Http::fake([
            '*/messages/31/source' => Http::response('', 500),
            '*/messages/32/source' => Http::response(self::relatorio($recipient)),
            '*/messages/3?' => Http::response(''),
            '*/folders/INBOX/messages?*' => Http::response(['data' => [self::aviso(32, $run), self::aviso(31, $run)]]),
        ]);
        foreach (range(1, 4) as $vez) {
            app(InboxSync::class)->run();
            $this->assertNull(Suppressions::activeFor($recipient), "leitura $vez");
        }
        app(InboxSync::class)->run();
        $this->assertNotNull(Suppressions::activeFor($recipient));
    }

    public function test_devolucao_bloqueia_o_endereco_e_as_demais_mensagens_ficam_intactas(): void
    {
        $this->ligarCaixa();
        $run = bin2hex(random_bytes(4));
        $recipient = "inexistente-$run@exemplo.com";
        self::enviado($recipient);
        $source = self::relatorio($recipient);
        Http::fake([
            '*/messages/12/source' => Http::response($source),
            '*/messages/12' => Http::response(''),
            '*/folders/INBOX/messages?*' => Http::response(['data' => [
                ['uid' => 12, 'messageId' => "<devolucao-$run@hostinger.com>", 'from' => ['name' => '', 'address' => 'mailer-daemon@hostinger.com'], 'to' => [['address' => 'nao-responda@orvya.net']], 'subject' => 'Undelivered Mail Returned to Sender', 'date' => '2026-12-08T12:00:00Z'],
                ['uid' => 11, 'messageId' => "<pergunta-$run@exemplo.com>", 'from' => ['name' => 'Cliente', 'address' => 'cliente@exemplo.com'], 'to' => [['address' => 'suporte@orvya.net']], 'subject' => 'Dúvida', 'date' => '2026-12-08T11:00:00Z'],
            ]]),
        ]);

        $this->assertSame(['processed' => 2, 'bounces' => 1], app(InboxSync::class)->run());
        $this->assertSame('HARD_BOUNCE', Suppressions::activeFor($recipient)?->reason);
        $this->assertSame($recipient, EmailInbound::admin()->where('messageId', "<devolucao-$run@hostinger.com>")->value('bounceEmail'));
        $this->assertFalse(EmailInbound::admin()->where('messageId', "<pergunta-$run@exemplo.com>")->exists());
        Http::assertNotSent(static fn (Request $r) => str_contains($r->url(), '/messages/11'));

        $this->assertSame(['processed' => 0, 'bounces' => 0], app(InboxSync::class)->run(), 'a segunda leitura não repete a devolução');
    }

    public function test_devolucao_temporaria_nao_desfaz_o_bloqueio_sem_prazo(): void
    {
        $run = bin2hex(random_bytes(4));
        Suppressions::block("manual-$run@exemplo.com", 'A pedido da pessoa');
        Suppressions::recordBounce("inexistente-$run@exemplo.com", '5.1.1', 'caixa inexistente');
        foreach (['manual' => ['MANUAL', 'A pedido da pessoa', null], 'inexistente' => ['HARD_BOUNCE', '5.1.1 caixa inexistente', null]] as $quem => $bloqueio) {
            foreach (range(1, Suppressions::SOFT_LIMIT) as $vez) {
                Suppressions::recordBounce("$quem-$run@exemplo.com", '4.2.2', 'caixa cheia');
                $row = Suppressions::activeFor("$quem-$run@exemplo.com");
                $this->assertSame($bloqueio, [$row?->reason, $row?->detail, $row?->suppressedUntil], "$quem, devolução $vez");
            }
        }
        $this->assertNotNull(Suppressions::blocking("inexistente-$run@exemplo.com", 'password.reset'), 'caixa que não existe segura também o e-mail de acesso');
    }

    public function test_o_ultimo_teste_vale_so_para_o_token_e_a_caixa_que_o_fizeram(): void
    {
        $this->ligarCaixa();
        Http::fake([
            '*/me' => Http::response(['data' => ['orderResourceId' => 'pedido', 'mailboxes' => [['resourceId' => 'caixa-1', 'address' => 'nao-responda@orvya.net'], ['resourceId' => 'caixa-2', 'address' => 'avisos@orvya.net']]]]),
            '*/webhooks' => static fn (Request $r) => Http::response(['data' => $r->method() === 'GET' ? [] : ['id' => 'aviso', 'secret' => 'segredo-do-aviso']]),
        ]);
        $client = $this->createSuperAdmin()['client'];
        foreach ([[['enabled' => true], true], [['token' => 'outro-token'], null], [['mailboxId' => 'caixa-2'], null]] as [$body, $ok]) {
            app(MailApiSettings::class)->update(['lastTest' => ['ok' => true, 'at' => '2027-01-02T12:00:00Z']]);
            $client->put('/superadmin/email/api', $body)->assertOk()->assertJsonPath('api.lastTest.ok', $ok);
        }
    }

    public function test_rotas_da_caixa_removidas_e_as_do_envio_mantidas(): void
    {
        $client = $this->createSuperAdmin()['client'];
        foreach (['mailbox', 'mailbox/1', 'library', 'inbound'] as $path) {
            $this->assertSame(404, $client->get("/superadmin/email/$path")->status(), $path);
        }
        $client->get('/superadmin/email')->assertOk()->assertJsonMissingPath('stats.inbound');
        $client->get('/superadmin/email/suppressions')->assertOk();
    }
}
