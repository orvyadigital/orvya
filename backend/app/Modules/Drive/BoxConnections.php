<?php

namespace App\Modules\Drive;

use App\Core\Services\AuditService;
use App\Core\Services\PersonalOauth;
use App\Core\Support\Crypto;
use App\Models\BoxConnection;
use App\Models\DropboxConnection;
use App\Models\GoogleDriveConnection;
use App\Models\OneDriveConnection;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Throwable;

/** Box de cada pessoa do escritório. O token de renovação é trocado a cada uso e vence com 60 dias parado. */
class BoxConnections extends CloudConnections
{
    public const SERVICE = 'box';

    public const NAME = 'Box';

    public const AUDIT = 'box';

    protected const CONNECTION = BoxConnection::class;

    protected const REVOKES_ONE = true;

    public function __construct(BoxPlatform $platform, PersonalOauth $oauth, AuditService $audit)
    {
        parent::__construct($platform, $oauth, $audit);
    }

    /** O Box não documenta o PKCE: a volta é conferida pelo `state` e pelo segredo do aplicativo. */
    protected function authorizationUrl(array $creds, array $p): string
    {
        return config('orvya.box.auth_url').'?'.http_build_query([
            'client_id' => $creds['clientId'], 'redirect_uri' => BoxPlatform::redirectUri(), 'response_type' => 'code', 'scope' => BoxPlatform::SCOPE, 'state' => $p['state'],
        ], '', '&', PHP_QUERY_RFC3986);
    }

    /** A resposta do Box não diz as permissões: a pessoa aceita todas ou nenhuma. */
    protected static function granted(array $scopes): bool
    {
        return true;
    }

    protected function account(array $t): array
    {
        return (new BoxClient(static fn () => $t['access_token']))->account();
    }

    protected static function open(\Closure $token, \Closure $refused): BoxClient
    {
        return new BoxClient($token, $refused);
    }

    protected function revoke(GoogleDriveConnection|OneDriveConnection|DropboxConnection|BoxConnection $c): void
    {
        $creds = $this->platform->credentials(true);
        $refresh = Crypto::tryDecrypt($c->refreshTokenEnc);
        if ($creds === null || $refresh === null) {
            return;
        }
        try {
            Http::asForm()->timeout(8)->withOptions(['allow_redirects' => false])
                ->post((string) config('orvya.box.revoke_url'), ['client_id' => $creds['clientId'], 'client_secret' => $creds['clientSecret'], 'token' => $refresh]);
        } catch (Throwable) {
            Log::info('[Box] O Box não respondeu à retirada do acesso.');
        }
    }
}
