<?php

namespace App\Core\Support;

use Illuminate\Http\Client\ConnectionException;

/** Falha de conexão com outro serviço, para quem não pode repetir o pedido às cegas. */
final class HttpFailure
{
    /**
     * A conexão nem abriu: nada chegou ao serviço. A resposta está no texto do erro, e não na classe dele: o prazo que acaba
     * depois do envio chega com a mesma classe, e aí o pedido pode ter sido atendido.
     */
    public static function neverOpened(ConnectionException $e): bool
    {
        return (bool) preg_match('/cURL error (?:5|6|7|35|60)\b|cURL error 28: (?:Connection time|Resolving timed out|SSL connection timeout|Failed to connect)/i', $e->getMessage());
    }
}
