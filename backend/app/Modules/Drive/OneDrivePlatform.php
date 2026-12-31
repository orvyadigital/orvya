<?php

namespace App\Modules\Drive;

use App\Core\Services\MicrosoftOidcService;
use App\Core\Services\PersonalAppSettings;
use App\Core\Services\SettingsService;
use App\Models\OneDriveConnection;
use Illuminate\Http\Client\Response;

/**
 * OneDrive dos escritórios: usa o aplicativo do Login com Microsoft, com as mesmas credenciais. Aqui ficam só o interruptor,
 * em Super Admin › Integrações › OneDrive, e a permissão, que a pessoa só dá ao conectar.
 */
class OneDrivePlatform extends PersonalAppSettings
{
    public const SETTING_KEY = 'microsoft.onedrive';

    /**
     * Os arquivos da própria pessoa: a Microsoft não tem uma permissão só para os escolhidos. Nenhuma que termine em `.All`,
     * que nas empresas só o administrador libera.
     */
    public const SCOPE = 'openid email profile offline_access Files.ReadWrite';

    protected const NAME = 'OneDrive';

    protected const CONFIG = 'onedrive';

    protected const CALLBACK = '/api/v1/onedrive/callback';

    protected const NOT_CONFIGURED = 'ONEDRIVE_NOT_CONFIGURED';

    protected const CONNECTION = OneDriveConnection::class;

    public function __construct(SettingsService $settings, private MicrosoftOidcService $app)
    {
        parent::__construct($settings);
    }

    /** As do aplicativo, mesmo com o login desligado: cada um tem o seu interruptor. */
    public function credentials(bool $evenOff = false): ?array
    {
        return $evenOff || ! empty(((array) $this->settings->get(self::SETTING_KEY, []))['enabled']) ? $this->app->credentials(true) : null;
    }

    /** @return array<string, mixed> */
    public function view(): array
    {
        return array_intersect_key($this->app->view(), array_flip(['source', 'clientId', 'secretMasked'])) + parent::view() + ['scopes' => explode(' ', self::SCOPE)];
    }

    /** As credenciais são salvas no Login com Microsoft. */
    public function save(array $input): array
    {
        return $this->setEnabled($input['enabled']);
    }

    protected function check(array $creds): array
    {
        return $this->app->check($creds, self::redirectUri());
    }

    public function tokenRequest(array $c, array $body): Response
    {
        return $this->app->tokenRequest($c, $body, (string) config('orvya.onedrive.token_url'));
    }
}
