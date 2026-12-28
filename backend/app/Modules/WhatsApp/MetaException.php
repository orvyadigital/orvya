<?php

namespace App\Modules\WhatsApp;

use App\Core\Errors\AppError;
use RuntimeException;

/**
 * Falha da API da Meta. `getMessage()` guarda o motivo técnico, sem token, para o registro; `userMessage()` é o que a
 * pessoa lê. `$unconfirmed`: a Meta recebeu o envio e não respondeu; a mensagem pode ter saído e não é repetida sozinha.
 */
class MetaException extends RuntimeException
{
    /** Limite de volume ou instabilidade: vale tentar de novo depois. */
    private const TRANSIENT = [1, 2, 4, 17, 341, 613, 80007, 80008, 130429, 131000, 131016, 131056, 131057, 133004];

    private const REVOKED = [0, 190];

    public const PAYMENT = 131042;

    public function __construct(string $message, public readonly ?int $metaCode = null, public readonly ?int $subcode = null, public readonly int $httpStatus = 0, public readonly bool $unconfirmed = false)
    {
        parent::__construct($message);
    }

    public function network(): bool
    {
        return $this->metaCode === null && ($this->httpStatus === 0 || $this->httpStatus >= 500);
    }

    public function transient(): bool
    {
        return ! $this->unconfirmed && ($this->network() || in_array($this->metaCode, self::TRANSIENT, true));
    }

    /** O token deixou de valer: a conexão precisa ser refeita. */
    public function revoked(): bool
    {
        return in_array($this->metaCode, self::REVOKED, true) || $this->httpStatus === 401;
    }

    public function userMessage(): string
    {
        return self::describe($this->metaCode) ?? 'O WhatsApp não aceitou o pedido agora. Tente de novo em instantes.';
    }

    public static function describe(?int $code): ?string
    {
        return match ($code) {
            0, 190 => 'A conexão com o WhatsApp venceu. Um administrador precisa conectar o número de novo.',
            3, 10, 200, 131005 => 'A conexão não tem permissão para esta ação. Um administrador precisa conectar o número de novo e autorizar tudo o que a Meta pede.',
            4, 613, 80007, 80008, 130429, 131056 => 'Muitas mensagens em pouco tempo. Aguarde um instante e tente de novo.',
            131016, 131057 => 'O WhatsApp está instável no momento. Tente de novo em instantes.',
            131021 => 'Este é o próprio número do escritório.',
            131026 => 'Este número não recebe mensagens pelo WhatsApp. Confira se está certo.',
            131031, 368 => 'A Meta bloqueou temporariamente a conta do WhatsApp do escritório. Veja o motivo no Gerenciador do WhatsApp.',
            self::PAYMENT => 'A Meta recusou o envio por falta de forma de pagamento. Um administrador precisa cadastrar um cartão no Gerenciador do WhatsApp.',
            131047 => 'Faz mais de 24 horas que o cliente escreveu. Envie um modelo aprovado para retomar a conversa.',
            131048 => 'A Meta limitou os envios deste número porque houve muitos bloqueios ou denúncias.',
            131049 => 'A Meta limitou as mensagens de divulgação para este cliente.',
            131050 => 'O cliente pediu para não receber mensagens de divulgação.',
            131051, 131052, 131053 => 'O WhatsApp não aceitou este arquivo. Confira o formato e o tamanho.',
            132000, 132005, 132012, 132018 => 'Os campos preenchidos não combinam com o modelo. Confira os textos, sem quebras de linha.',
            132001 => 'Este modelo não existe mais ou ainda não foi aprovado.',
            132007 => 'O texto do modelo não segue as regras da Meta.',
            132015, 132016 => 'A Meta pausou este modelo por baixa qualidade.',
            133010, 131045 => 'O número ainda não terminou de ser ativado na Meta.',
            133005 => 'O PIN da confirmação em duas etapas não confere.',
            default => null,
        };
    }

    public function toAppError(): AppError
    {
        $status = $this->network() ? 502 : ($this->transient() ? 429 : 422);

        return new AppError($status, 'WHATSAPP_META_ERROR', $this->userMessage(), ['metaCode' => $this->metaCode]);
    }
}
