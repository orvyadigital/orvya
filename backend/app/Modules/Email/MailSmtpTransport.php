<?php

namespace App\Modules\Email;

use Symfony\Component\Mailer\Exception\TransportExceptionInterface;
use Symfony\Component\Mailer\Transport\Smtp\EsmtpTransport;

/**
 * SMTP que separa a recusa do envio incerto. Entregue a mensagem inteira, só a resposta final diz se o servidor ficou com
 * ela: com código de erro, não ficou; sem resposta, pode ter ficado (MailSmtpUncertainException). Essa resposta tem prazo
 * próprio, porque muitos servidores examinam a mensagem antes de confirmar.
 */
final class MailSmtpTransport extends EsmtpTransport
{
    /** Como o Symfony avisa o fim do conteúdo. */
    private const END_OF_DATA = "\r\n.\r\n";

    /**
     * @param  int  $deadline  prazo de cada resposta, em segundos
     * @param  int  $confirmationDeadline  prazo da resposta final
     */
    public function __construct(string $host, int $port, bool $tls, private readonly int $deadline, private readonly int $confirmationDeadline)
    {
        parent::__construct($host, $port, $tls);
        $stream = $this->getStream();
        if (method_exists($stream, 'setTimeout')) {
            $stream->setTimeout($deadline);
        }
    }

    public function executeCommand(string $command, array $codes): string
    {
        if ($command !== self::END_OF_DATA) {
            return parent::executeCommand($command, $codes);
        }
        // Se a escrita falhar, o servidor não tem a mensagem inteira, e ela pode ser enviada de novo.
        $this->getStream()->write($command);
        $this->waitUpTo($this->confirmationDeadline);
        try {
            // Comando vazio: só lê e confere a resposta.
            return parent::executeCommand('', $codes);
        } catch (TransportExceptionInterface $e) {
            throw $e->getCode() === 0 ? new MailSmtpUncertainException('O servidor de e-mail não confirmou o recebimento. '.$e->getMessage(), 0, $e) : $e;
        } finally {
            $this->waitUpTo($this->deadline);
        }
    }

    /** O Symfony só aceita o prazo antes de conectar; com a conexão aberta, ele muda no próprio socket. */
    private function waitUpTo(int $seconds): void
    {
        $socket = (fn () => $this->out ?? null)->call($this->getStream());
        if (is_resource($socket)) {
            stream_set_timeout($socket, $seconds);
        }
    }
}
