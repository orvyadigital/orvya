<?php

namespace Tests\Feature;

use App\Core\Services\MailService;
use App\Core\Services\SettingsService;
use App\Models\OutboundMessage;
use App\Modules\Email\MailApiSettings;
use App\Modules\Email\MailSmtpTransport;
use App\Modules\Email\MailSmtpUncertainException;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Support\Facades\Http;
use PHPUnit\Framework\Attributes\DataProvider;
use Symfony\Component\Mime\Email;
use Tests\TestCase;
use Throwable;

/** Envio de e-mail, pela API e pelo SMTP: a mensagem só é tentada de novo quando com certeza não saiu. */
class EmailEnvioIncertoTest extends TestCase
{
    /** @var list<string> */
    private array $arquivos = [];

    /** @var resource|null */
    private $servidor = null;

    protected function setUp(): void
    {
        parent::setUp();
        $api = app(MailApiSettings::class);
        $api->update(['tokenEnc' => $api->enc('token-de-teste'), 'mailboxId' => 'caixa-1', 'address' => 'nao-responda@orvya.net', 'enabled' => true]);
        config(['orvya.smtp.host' => null]);
    }

    protected function tearDown(): void
    {
        if (is_resource($this->servidor)) {
            proc_terminate($this->servidor);
            proc_close($this->servidor);
        }
        foreach ($this->arquivos as $arquivo) {
            @unlink($arquivo);
        }
        app(SettingsService::class)->remove('mail.smtp');
        app(MailApiSettings::class)->clear();
        parent::tearDown();
    }

    private function mensagem(array $payload = []): OutboundMessage
    {
        return OutboundMessage::admin()->create(['channel' => 'EMAIL', 'template' => 'generic', 'subject' => 'Aviso', 'payload' => ['html' => '<p>Olá</p>', 'text' => 'Olá'] + $payload, 'to' => 'incerto-'.self::uid().'@exemplo.com', 'status' => 'QUEUED', 'attempts' => 0]);
    }

    private function voltaParaAFila(OutboundMessage $out): bool
    {
        try {
            app(MailService::class)->deliver(['outboundId' => $out->id]);

            return false;
        } catch (Throwable) {
            return true;
        }
    }

    private function arquivo(string $conteudo): string
    {
        $caminho = tempnam(sys_get_temp_dir(), 'smtp');
        file_put_contents($caminho, $conteudo);

        return $this->arquivos[] = $caminho;
    }

    /**
     * Servidor SMTP local. Recebida a mensagem inteira, espera `$demora` segundos e responde `$confirmacao` ou, com ela
     * vazia, encerra a conexão sem responder.
     *
     * @return array{0: int, 1: string} porta e arquivo com um ponto para cada mensagem recebida
     */
    private function servidorSmtp(string $confirmacao, int $demora = 0): array
    {
        $recebidas = $this->arquivo('');
        $script = $this->arquivo(<<<'PHP'
            <?php
            [, $recebidas, $confirmacao, $demora] = $argv;
            $socket = stream_socket_server('tcp://127.0.0.1:0');
            echo substr(strrchr(stream_socket_get_name($socket, false), ':'), 1), "\n";
            while (true) {
                $c = @stream_socket_accept($socket, 60);
                if ($c === false) {
                    continue;
                }
                fwrite($c, "220 servidor de teste\r\n");
                $conteudo = false;
                while (($linha = fgets($c)) !== false) {
                    if (! $conteudo) {
                        $conteudo = $linha === "DATA\r\n";
                        fwrite($c, $conteudo ? "354 Pode mandar\r\n" : ($linha === "QUIT\r\n" ? "221 Ate logo\r\n" : "250 Ok\r\n"));
                    } elseif ($linha === ".\r\n") {
                        $conteudo = false;
                        file_put_contents($recebidas, '.', FILE_APPEND);
                        sleep((int) $demora);
                        if ($confirmacao === '') {
                            break;
                        }
                        fwrite($c, "$confirmacao\r\n");
                    }
                }
                fclose($c);
            }
            PHP);
        $this->servidor = proc_open([PHP_BINARY, $script, $recebidas, $confirmacao, (string) $demora], [1 => ['pipe', 'w'], 2 => ['file', '/dev/null', 'w']], $pipes);
        $porta = (int) fgets($pipes[1]);
        self::assertGreaterThan(0, $porta, 'o servidor local não subiu');

        return [$porta, $recebidas];
    }

    /** @return array<string, array{0: int|string, 1: bool}> resposta do provedor e se a mensagem pode ser tentada de novo */
    public static function respostas(): array
    {
        return [
            'erro interno' => [500, false],
            'sem resposta do servidor de trás' => [504, false],
            'tempo esgotado depois de enviar' => ['cURL error 28: Operation timed out after 30001 milliseconds with 0 bytes received', false],
            'conexão encerrada no meio' => ['cURL error 56: Recv failure: Connection timed out', false],
            'muitas requisições' => [429, true],
            'conexão que não abriu' => ['cURL error 28: Connection timed out after 8001 milliseconds', true],
            'endereço não encontrado' => ['cURL error 6: Could not resolve host', true],
        ];
    }

    #[DataProvider('respostas')]
    public function test_so_tenta_de_novo_quando_a_mensagem_nao_saiu(int|string $resposta, bool $repete): void
    {
        $chamadas = 0;
        Http::fake(['*' => static function () use ($resposta, &$chamadas) {
            $chamadas++;

            return is_int($resposta) ? Http::response(['error' => 'x'], $resposta) : throw new ConnectionException($resposta);
        }]);
        $out = $this->mensagem();
        $this->assertSame($repete, $this->voltaParaAFila($out));
        $row = OutboundMessage::admin()->findOrFail($out->id);
        $this->assertSame(['FAILED', $repete], [$row->status, $row->attempts < MailService::MAX_MAIL_ATTEMPTS]);

        // Nem outra execução da fila repete o envio incerto.
        $this->voltaParaAFila($out);
        $this->assertSame($repete ? 2 : 1, $chamadas);
        OutboundMessage::admin()->where('id', $out->id)->delete();
    }

    /** @return array<string, array{0: string, 1: string, 2: int}> resposta depois do conteúdo, situação e envios em duas execuções da fila */
    public static function confirmacoes(): array
    {
        return [
            'mensagem aceita' => ['250 Ok', 'SENT', 1],
            'mensagem recusada' => ['451 Tente mais tarde', 'FAILED', 2],
            'conexão encerrada sem confirmar' => ['', 'FAILED', 1],
        ];
    }

    #[DataProvider('confirmacoes')]
    public function test_pelo_smtp_so_tenta_de_novo_quando_o_servidor_recusou(string $confirmacao, string $situacao, int $envios): void
    {
        Http::fake();
        [$porta, $recebidas] = $this->servidorSmtp($confirmacao);
        app(SettingsService::class)->set('mail.smtp', ['host' => '127.0.0.1', 'port' => $porta, 'security' => 'NONE', 'fromName' => 'Orvya', 'fromEmail' => 'nao-responda@orvya.net']);
        // Com a resposta para o escritório, a mensagem sai pelo SMTP mesmo com a API ligada.
        $out = $this->mensagem(['replyTo' => 'contato@escritorio.test']);

        $this->assertSame($envios > 1, $this->voltaParaAFila($out));
        $this->voltaParaAFila($out);
        $this->assertSame($envios, strlen((string) file_get_contents($recebidas)));
        $row = OutboundMessage::admin()->findOrFail($out->id);
        // O envio incerto aparece entre as falhas de e-mail do Super Admin, com o motivo.
        $this->assertSame([$situacao, $confirmacao === ''], [$row->status, str_starts_with((string) $row->error, 'Pode ter sido entregue')]);
        Http::assertNothingSent();
        OutboundMessage::admin()->where('id', $out->id)->delete();
    }

    /** @return array<string, array{0: int, 1: bool}> prazo da confirmação, em segundos, e se ela chega a tempo */
    public static function prazos(): array
    {
        return ['a tempo' => [6, true], 'tarde demais' => [1, false]];
    }

    #[DataProvider('prazos')]
    public function test_a_confirmacao_do_smtp_tem_prazo_proprio(int $prazo, bool $chega): void
    {
        // A confirmação leva 3 s; as outras respostas têm 1 s de prazo.
        [$porta] = $this->servidorSmtp('250 Ok', 3);
        $smtp = new MailSmtpTransport('127.0.0.1', $porta, false, 1, $prazo);
        if (! $chega) {
            $this->expectException(MailSmtpUncertainException::class);
        }
        $this->assertNotNull($smtp->send((new Email)->from('nao-responda@orvya.net')->to('cliente@exemplo.com')->subject('Aviso')->text('Olá')));
    }
}
