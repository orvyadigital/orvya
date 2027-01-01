<?php

namespace App\Modules\Email;

use RuntimeException;

/**
 * Falha no envio pela Mail API. `$notSent`: com certeza não saiu (pode ir pelo SMTP de reserva sem risco de duplicar).
 * `$uncertain`: pode ter saído, e repetir o envio pode duplicar o e-mail.
 */
final class MailApiTransportException extends RuntimeException
{
    public function __construct(string $message, public readonly bool $notSent, public readonly int $status = 0, public readonly bool $uncertain = false)
    {
        parent::__construct($message);
    }
}
