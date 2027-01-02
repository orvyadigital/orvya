<?php

namespace App\Modules\Captain\Knowledge;

use RuntimeException;

/** O documento não cabe no prazo de uma leitura: o que falta fica para outra volta, que continua de onde esta parou. */
class ReadingPaused extends RuntimeException
{
    protected $message = 'O documento não coube no prazo da leitura.';
}
