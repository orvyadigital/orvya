<?php

namespace App\Modules\Matters;

use App\Core\Support\Js;

/** Funções sobre as partes devolvidas pelo provedor judicial (court-data.provider.ts). */
final class CourtDataUtils
{
    /**
     * Processo apto a cadastro na busca em lote: ao menos dois polos distintos identificados (ativo e passivo,
     * ativo e terceiro interessado ou passivo e terceiro). Só um polo (apenas ativo ou apenas passivo) não basta.
     *
     * @param  iterable<array{name?: ?string, pole?: ?string}>  $parties
     */
    public static function hasRegistrablePoles(iterable $parties): bool
    {
        $poles = [];
        foreach ($parties as $party) {
            if (Js::trim((string) ($party['name'] ?? '')) !== '') {
                $poles[$party['pole'] ?? ''] = true;
            }
        }

        return count($poles) >= 2;
    }
}
