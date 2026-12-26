<?php

namespace App\Modules\Agreements;

use RuntimeException;

/** Recusa por regra das ferramentas de acordo: um código fixo, que o atendimento reconhece, e a frase que diz o que falta. */
final class AgreementRefusal extends RuntimeException
{
    public const IDENTITY = 'IDENTIDADE_NAO_CONFIRMADA';

    public const NOT_FOUND = 'NAO_ENCONTRADO';

    public const LIMITS = 'FORA_DO_LIMITE';

    public const AUTHORIZATION = 'PRECISA_AUTORIZACAO';

    public const IN_PROGRESS = 'ACORDO_EM_ANDAMENTO';

    public const WAITING_ANSWER = 'AGUARDANDO_RESPOSTA_DO_DEVEDOR';

    public const UNSIGNED = 'ASSINATURA_PENDENTE';

    public const TEAM = 'PRECISA_EQUIPE';

    public const UNAVAILABLE = 'INDISPONIVEL';

    public function __construct(public readonly string $refusal, string $sentence)
    {
        parent::__construct($sentence);
    }

    public function answer(): string
    {
        return "{$this->refusal}: {$this->getMessage()}";
    }
}
