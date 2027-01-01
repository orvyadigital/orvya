<?php

namespace Tests\Feature;

use App\Core\Services\MailService;
use App\Models\OutboundMessage;
use App\Modules\Email\MailApiSettings;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Support\Facades\Http;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;
use Throwable;

/** Envio pela API de e-mail: a mensagem só é tentada de novo quando com certeza não saiu. */
class EmailEnvioIncertoTest extends TestCase
{
    protected function setUp(): void
    {
        parent::setUp();
        $api = app(MailApiSettings::class);
        $api->update(['tokenEnc' => $api->enc('token-de-teste'), 'mailboxId' => 'caixa-1', 'address' => 'nao-responda@orvya.net', 'enabled' => true]);
        config(['orvya.smtp.host' => null]);
    }

    protected function tearDown(): void
    {
        app(MailApiSettings::class)->clear();
        parent::tearDown();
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
        $out = OutboundMessage::admin()->create(['channel' => 'EMAIL', 'template' => 'generic', 'subject' => 'Aviso', 'payload' => ['html' => '<p>Olá</p>', 'text' => 'Olá'], 'to' => 'incerto-'.self::uid().'@exemplo.com', 'status' => 'QUEUED', 'attempts' => 0]);
        $voltaParaAFila = static function () use ($out): bool {
            try {
                app(MailService::class)->deliver(['outboundId' => $out->id]);

                return false;
            } catch (Throwable) {
                return true;
            }
        };
        $this->assertSame($repete, $voltaParaAFila());
        $row = OutboundMessage::admin()->findOrFail($out->id);
        $this->assertSame(['FAILED', $repete], [$row->status, $row->attempts < MailService::MAX_MAIL_ATTEMPTS]);

        // Nem outra execução da fila repete o envio incerto.
        $voltaParaAFila();
        $this->assertSame($repete ? 2 : 1, $chamadas);
        OutboundMessage::admin()->where('id', $out->id)->delete();
    }
}
