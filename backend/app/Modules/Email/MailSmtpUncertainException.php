<?php

namespace App\Modules\Email;

use Symfony\Component\Mailer\Exception\TransportException;

/** O servidor recebeu a mensagem inteira e não confirmou: pode ter saído, e repetir o envio pode duplicar o e-mail. */
final class MailSmtpUncertainException extends TransportException {}
