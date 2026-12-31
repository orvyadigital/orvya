<?php

namespace App\Modules\Drive;

use App\Core\Services\AuditService;
use App\Core\Services\PersonalOauth;
use App\Core\Support\Crypto;
use App\Models\GoogleDriveConnection;
use App\Models\OneDriveConnection;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Throwable;

/** Google Drive de cada pessoa do escritório. */
class DriveConnections extends CloudConnections
{
    public const SERVICE = 'google-drive';

    public const NAME = 'Google Drive';

    public const AUDIT = 'drive';

    public function __construct(DrivePlatform $platform, PersonalOauth $oauth, AuditService $audit)
    {
        parent::__construct($platform, $oauth, $audit);
    }

    protected function authorizationUrl(array $creds, array $p): string
    {
        return config('orvya.google_drive.auth_url').'?'.http_build_query([
            'client_id' => $creds['clientId'], 'redirect_uri' => DrivePlatform::redirectUri(), 'response_type' => 'code', 'scope' => DrivePlatform::SCOPE,
            'state' => $p['state'], 'code_challenge' => $p['challenge'], 'code_challenge_method' => 'S256',
            // `offline` com `consent`: o Google só devolve o token de renovação quando pede o consentimento.
            'access_type' => 'offline', 'prompt' => 'select_account consent',
        ], '', '&', PHP_QUERY_RFC3986);
    }

    protected static function granted(array $scopes): bool
    {
        return in_array(DrivePlatform::SCOPE, $scopes, true);
    }

    protected function account(array $t): array
    {
        return (new DriveClient(static fn () => $t['access_token']))->account();
    }

    protected static function open(\Closure $token, \Closure $refused): DriveClient
    {
        return new DriveClient($token, $refused);
    }

    /**
     * O que a janela de escolha do Google precisa no navegador: um token de curta duração, que só alcança os arquivos já
     * escolhidos, e as chaves públicas do aplicativo.
     */
    public function picker(): array
    {
        $creds = $this->credentials();

        return [
            'accessToken' => $this->accessToken($this->active()), 'apiKey' => $creds['apiKey'], 'appId' => $creds['projectNumber'],
            'scriptUrl' => (string) config('orvya.google_drive.picker_url'),
        ];
    }

    /** O Google retira a autorização da conta inteira: só quando nenhum outro escritório a usa. */
    protected static function revoke(GoogleDriveConnection|OneDriveConnection $c): void
    {
        if (GoogleDriveConnection::admin()->where('email', $c->email)->where('status', 'ACTIVE')->where('id', '!=', $c->id)->exists()) {
            return;
        }
        try {
            Http::asForm()->timeout(8)->withOptions(['allow_redirects' => false])->post((string) config('orvya.google_drive.revoke_url'), ['token' => Crypto::decrypt($c->refreshTokenEnc)]);
        } catch (Throwable) {
            Log::info('[Google Drive] O Google não respondeu à retirada do acesso.');
        }
    }
}
