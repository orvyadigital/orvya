<?php

namespace App\Modules\Drive;

use App\Models\BoxConnection;
use Illuminate\Http\Client\Response;
use Throwable;

/** Aplicativo do Orvya no Box (Client ID e Client Secret), nas variáveis BOX_* ou em Super Admin › Integrações › Box. */
class BoxPlatform extends CloudPlatform
{
    public const SETTING_KEY = 'box.files';

    /** Ler e gravar arquivos e pastas: o Box não tem uma permissão só para os escolhidos. Nenhuma de administrar a empresa. */
    public const SCOPE = 'root_readwrite';

    protected const NAME = 'Box';

    protected const CONFIG = 'box';

    protected const CALLBACK = '/api/v1/box/callback';

    protected const NOT_CONFIGURED = 'BOX_NOT_CONFIGURED';

    protected const CONNECTION = BoxConnection::class;

    /** Um token inventado: `invalid_grant` prova que o Box aceitou o cliente e o segredo. */
    protected function check(array $creds): array
    {
        try {
            $r = $this->tokenRequest($creds, ['grant_type' => 'refresh_token', 'refresh_token' => 'orvya-teste-de-credenciais']);
        } catch (Throwable) {
            return self::result(false, false);
        }

        return self::result(self::errorCode($r) === 'invalid_grant', $r->clientError() && $r->status() !== 429);
    }

    /** Sem o verificador do PKCE, que o Box não documenta. */
    public function tokenRequest(array $c, array $body): Response
    {
        unset($body['code_verifier']);

        return parent::tokenRequest($c, $body);
    }
}
