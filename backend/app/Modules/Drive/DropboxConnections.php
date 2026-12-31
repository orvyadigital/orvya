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

/** Dropbox de cada pessoa do escritório. */
class DropboxConnections extends CloudConnections
{
    public const SERVICE = 'dropbox';

    public const NAME = 'Dropbox';

    public const AUDIT = 'dropbox';

    protected const CONNECTION = DropboxConnection::class;

    protected const REVOKES_ONE = true;

    public function __construct(DropboxPlatform $platform, PersonalOauth $oauth, AuditService $audit)
    {
        parent::__construct($platform, $oauth, $audit);
    }

    protected function authorizationUrl(array $creds, array $p): string
    {
        return config('orvya.dropbox.auth_url').'?'.http_build_query([
            'client_id' => $creds['clientId'], 'redirect_uri' => DropboxPlatform::redirectUri(), 'response_type' => 'code', 'scope' => DropboxPlatform::SCOPE,
            'state' => $p['state'], 'code_challenge' => $p['challenge'], 'code_challenge_method' => 'S256',
            // Sem `offline`, o Dropbox não devolve o token de renovação.
            'token_access_type' => 'offline', 'locale' => 'pt_BR',
        ], '', '&', PHP_QUERY_RFC3986);
    }

    protected static function granted(array $scopes): bool
    {
        return array_diff(explode(' ', DropboxPlatform::SCOPE), $scopes) === [];
    }

    protected function account(array $t): array
    {
        return (new DropboxClient(static fn () => $t['access_token']))->account();
    }

    protected static function open(\Closure $token, \Closure $refused): DropboxClient
    {
        return new DropboxClient($token, $refused);
    }

    /** Quem retira o acesso é um token de acesso, que se pede com o de renovação. */
    protected function revoke(GoogleDriveConnection|OneDriveConnection|DropboxConnection|BoxConnection $c): void
    {
        $creds = $this->platform->credentials(true);
        $refresh = Crypto::tryDecrypt($c->refreshTokenEnc);
        if ($creds === null || $refresh === null) {
            return;
        }
        try {
            $token = $this->platform->tokenRequest($creds, ['grant_type' => 'refresh_token', 'refresh_token' => $refresh])->json('access_token');
            // Recusado: o acesso já não valia.
            if (is_string($token) && $token !== '') {
                Http::withToken($token)->timeout(8)->withOptions(['allow_redirects' => false])->withBody('null', 'application/json')
                    ->post(rtrim((string) config('orvya.dropbox.api_url'), '/').'/2/auth/token/revoke');
            }
        } catch (Throwable) {
            Log::info('[Dropbox] O Dropbox não respondeu à retirada do acesso.');
        }
    }
}
