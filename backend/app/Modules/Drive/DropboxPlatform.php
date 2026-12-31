<?php

namespace App\Modules\Drive;

use App\Models\DropboxConnection;
use Illuminate\Support\Facades\Http;
use Throwable;

/** Aplicativo do Orvya no Dropbox (App key e App secret), nas variáveis DROPBOX_* ou em Super Admin › Integrações › Dropbox. */
class DropboxPlatform extends CloudPlatform
{
    public const SETTING_KEY = 'dropbox.files';

    /** Ler e gravar arquivos: o Dropbox não tem uma permissão só para os escolhidos. Sem a de compartilhar nem a de apagar em definitivo. */
    public const SCOPE = 'account_info.read files.metadata.read files.content.read files.content.write';

    protected const NAME = 'Dropbox';

    protected const CONFIG = 'dropbox';

    protected const CALLBACK = '/api/v1/dropbox/callback';

    protected const NOT_CONFIGURED = 'DROPBOX_NOT_CONFIGURED';

    protected const CONNECTION = DropboxConnection::class;

    /** O Dropbox tem um pedido só para isto, que devolve o texto mandado. */
    protected function check(array $creds): array
    {
        try {
            $r = Http::withBasicAuth($creds['clientId'], $creds['clientSecret'])->acceptJson()->timeout(10)->withOptions(['allow_redirects' => false])
                ->post(rtrim((string) config('orvya.dropbox.api_url'), '/').'/2/check/app', ['query' => 'orvya']);
        } catch (Throwable) {
            return self::result(false, false);
        }

        return self::result($r->successful() && $r->json('result') === 'orvya', in_array($r->status(), [400, 401], true));
    }
}
