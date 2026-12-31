<?php

namespace App\Core\Services;

use RuntimeException;

/** Falha do fluxo da Microsoft com o código exibido pela tela de origem (`?erroMicrosoft=<código>`). */
class MicrosoftFlowError extends RuntimeException
{
    public function __construct(public readonly string $flowCode)
    {
        parent::__construct($flowCode);
    }
}
