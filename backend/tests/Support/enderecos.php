<?php

namespace App\Modules\Captain\Knowledge;

/**
 * O endereço dos testes (`ferramenta.teste`) responde um IP público sem depender de DNS: a conferência recusa também a
 * faixa de documentação, que é a do nome no /etc/hosts do contêiner. Nada é chamado de verdade, as respostas são simuladas.
 *
 * @return list<string>|false
 */
function gethostbynamel(string $hostname): array|false
{
    return $hostname === 'ferramenta.teste' ? ['1.1.1.1'] : \gethostbynamel($hostname);
}
