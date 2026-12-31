<?php

namespace App\Modules\Drive;

use App\Core\Services\AuditService;
use App\Core\Services\PersonalOauth;
use App\Models\OneDriveConnection;

/**
 * OneDrive de cada pessoa do escritório, pessoal ou de empresa. A Microsoft não deixa um aplicativo retirar o próprio acesso:
 * desconectar apaga os tokens, e a pessoa tira o nome do Orvya da lista na conta dela.
 */
class OneDriveConnections extends CloudConnections
{
    public const SERVICE = 'onedrive';

    public const NAME = 'OneDrive';

    public const AUDIT = 'onedrive';

    protected const CONNECTION = OneDriveConnection::class;

    public function __construct(OneDrivePlatform $platform, PersonalOauth $oauth, AuditService $audit)
    {
        parent::__construct($platform, $oauth, $audit);
    }

    protected function authorizationUrl(array $creds, array $p): string
    {
        return config('orvya.onedrive.auth_url').'?'.http_build_query([
            'client_id' => $creds['clientId'], 'redirect_uri' => OneDrivePlatform::redirectUri(), 'response_type' => 'code', 'response_mode' => 'query', 'scope' => OneDrivePlatform::SCOPE,
            'state' => $p['state'], 'code_challenge' => $p['challenge'], 'code_challenge_method' => 'S256', 'prompt' => 'select_account',
        ], '', '&', PHP_QUERY_RFC3986);
    }

    /** Volta da janela. Empresas podem exigir que o administrador libere o aplicativo antes: a tela diz isso, e não só que falhou. */
    public function callback(array $q): string
    {
        $path = parent::callback($q);
        $admin = ($q['error'] ?? null) === 'consent_required' || (is_string($q['error_description'] ?? null) && preg_match('/AADSTS(65001|9009[0457]|900941|50105|530\d\d)\b/', $q['error_description']));

        return $admin ? (string) preg_replace('/=(cancelado|falhou)$/D', '=aprovacao', $path) : $path;
    }

    /** A Microsoft devolve o escopo com ou sem o endereço do Graph antes. */
    protected static function granted(array $scopes): bool
    {
        return array_any($scopes, static fn (string $s) => strcasecmp(basename($s), 'Files.ReadWrite') === 0);
    }

    /** A identidade vem no ID token, recebido direto da Microsoft por HTTPS, e só serve para a pessoa reconhecer a conta na tela. */
    protected function account(array $t): array
    {
        (new OneDriveClient(static fn () => $t['access_token']))->check();
        $claims = json_decode((string) base64_decode(strtr(explode('.', (string) ($t['id_token'] ?? ''))[1] ?? '', '-_', '+/')), true);
        $text = static fn (string $claim): string => is_array($claims) && is_string($claims[$claim] ?? null) ? trim($claims[$claim]) : '';

        return ['email' => mb_substr($text('email') ?: $text('preferred_username'), 0, 320), 'name' => mb_substr($text('name'), 0, 200) ?: null];
    }

    protected static function open(\Closure $token, \Closure $refused): OneDriveClient
    {
        return new OneDriveClient($token, $refused);
    }

    /** Uma página da janela de escolha. @param  array{folderId?: ?string, q?: ?string, next?: ?string}  $input */
    public function browse(array $input): array
    {
        /** @var OneDriveClient $client */
        $client = $this->client();

        return $client->browse($input['folderId'] ?? null, (string) ($input['q'] ?? ''), $input['next'] ?? null);
    }
}
