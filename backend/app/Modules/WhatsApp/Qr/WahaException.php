<?php

namespace App\Modules\WhatsApp\Qr;

use App\Core\Errors\AppError;
use App\Core\Errors\Errors;
use RuntimeException;

/**
 * Falha do serviço que mantém os aparelhos conectados. `getMessage()` guarda o motivo técnico, para o registro;
 * `userMessage()` é o que a pessoa lê. `$unconfirmed`: o pedido de envio, ou o de criar um grupo, saiu e ficou sem
 * resposta; pode ter valido e não é repetido.
 */
class WahaException extends RuntimeException
{
    /** Bloqueio temporário para iniciar conversas (Reachout Timelock). */
    public const NEW_CHATS = 463;

    /** Cota de conversas novas esgotada (Message Capping). */
    public const QUOTA = 475;

    public function __construct(
        string $message,
        public readonly ?int $status = null,
        public readonly ?int $restriction = null,
        public readonly bool $unconfirmed = false,
        public readonly bool $sessionDown = false,
        public readonly bool $overLimit = false,
    ) {
        parent::__construct($message);
    }

    /** Código de restrição citado na resposta do serviço. */
    public static function restrictionIn(string $text): ?int
    {
        return preg_match('/\b(463|475)\b/', $text, $m) ? (int) $m[1] : null;
    }

    /**
     * Rede, serviço fora do ar ou sessão que está voltando: vale tentar depois. Só para leitura; envio nunca é repetido
     * sozinho. Número que perdeu a conexão de vez nem chega aqui ({@see QrConnection::client}).
     */
    public function transient(): bool
    {
        return $this->restriction === null && ($this->sessionDown || $this->status === null || $this->status === 429 || $this->status >= 500);
    }

    public function userMessage(): string
    {
        return match (true) {
            $this->restriction === self::NEW_CHATS => 'O WhatsApp bloqueou por um tempo este número para iniciar conversas. A mensagem não saiu. Não reconecte o número: espere o prazo.',
            $this->restriction === self::QUOTA => 'O número chegou ao limite de conversas novas do WhatsApp. A mensagem não saiu. Não reconecte o número: espere o prazo.',
            $this->unconfirmed => 'O WhatsApp não confirmou o envio. Confira no celular antes de mandar de novo.',
            $this->sessionDown => 'O número está sem conexão com o WhatsApp. A mensagem não saiu.',
            default => 'Não foi possível enviar pelo WhatsApp agora. Tente de novo em instantes.',
        };
    }

    public function toAppError(): AppError
    {
        return Errors::rule('WHATSAPP_QR_FAILED', $this->userMessage());
    }
}
