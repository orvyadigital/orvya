<?php

namespace App\Modules\Drive;

use App\Core\Errors\Errors;
use App\Core\Services\PersonalAppSettings;
use App\Models\GoogleDriveConnection;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Http;
use Throwable;

/**
 * Aplicativo do Orvya no Google Cloud para o Google Drive: cliente OAuth, chave do seletor de arquivos e número do
 * projeto. Fica nas variáveis GOOGLE_DRIVE_* ou em Super Admin › Integrações › Google Drive.
 */
class DrivePlatform extends PersonalAppSettings
{
    public const SETTING_KEY = 'google.drive';

    /**
     * `drive.readonly` para a janela de escolha do Orvya listar as pastas (31/12/2026, pedido do dono; antes, a janela do
     * Google, só com `drive.file`), e `drive.file` para gravar. O Google trata a leitura como permissão restrita: fora do
     * ambiente de teste, o aplicativo precisa passar pela verificação dele.
     */
    public const SCOPE = 'https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/drive.readonly';

    protected const NAME = 'Google Drive';

    protected const CONFIG = 'google_drive';

    protected const CALLBACK = '/api/v1/drive/callback';

    protected const NOT_CONFIGURED = 'GOOGLE_NOT_CONFIGURED';

    protected const CONNECTION = GoogleDriveConnection::class;

    protected const PLAIN = ['clientId' => 'client_id', 'projectNumber' => 'project_number'];

    protected const SECRETS = ['clientSecret' => ['client_secret', 'secretLast4'], 'apiKey' => ['api_key', 'apiKeyLast4']];

    /** @return array<string, mixed> */
    public function view(): array
    {
        $url = parse_url((string) config('orvya.app_url'));

        return parent::view() + [
            'apiKeyMasked' => $this->masked('apiKey', 'Definida por variável de ambiente'),
            'javascriptOrigin' => ($url['scheme'] ?? 'http').'://'.($url['host'] ?? '').(isset($url['port']) ? ":{$url['port']}" : ''),
            'scopes' => ['drive.file', 'drive.readonly'],
        ];
    }

    /** @param array{enabled: bool, clientId: string, clientSecret?: ?string, apiKey?: ?string, projectNumber: string} $input */
    public function save(array $input): array
    {
        [$cur, $typed] = $this->begin($input, ['clientSecret' => 'Informe o Client Secret.', 'apiKey' => 'Informe a chave de API.']);
        $t = null;
        if (isset($typed['clientSecret']) && $input['enabled']) {
            $t = $this->check(['clientId' => $input['clientId'], 'clientSecret' => $typed['clientSecret']]);
            if (! $t['ok'] && ($t['code'] ?? null) === 'GOOGLE_INVALID_CLIENT') {
                throw Errors::field('clientSecret', (string) $t['error']);
            }
        }

        return $this->store($cur, $typed, $input['enabled'], $input, ['enabled' => $input['enabled']], $t);
    }

    /** Troca de um código inventado: `invalid_grant` prova que o Google aceitou o cliente e o segredo. */
    protected function check(array $creds): array
    {
        try {
            $r = $this->tokenRequest($creds, ['grant_type' => 'authorization_code', 'code' => 'orvya-teste-de-credenciais', 'redirect_uri' => self::redirectUri()]);
        } catch (Throwable) {
            return ['ok' => false, 'error' => 'Não foi possível falar com o Google. Tente novamente em alguns minutos.', 'code' => 'GOOGLE_NETWORK'];
        }

        return match (self::errorCode($r)) {
            'invalid_grant' => ['ok' => true],
            'invalid_client', 'unauthorized_client' => ['ok' => false, 'error' => 'Client ID ou Client Secret incorretos.', 'code' => 'GOOGLE_INVALID_CLIENT'],
            'redirect_uri_mismatch' => ['ok' => false, 'error' => 'Endereço de retorno não autorizado no Google Cloud: '.self::redirectUri(), 'code' => 'GOOGLE_REDIRECT_MISMATCH'],
            default => ['ok' => false, 'error' => 'Resposta inesperada do Google.', 'code' => 'GOOGLE_ERROR'],
        };
    }

    /**
     * Pedido ao endereço de tokens do Google.
     *
     * @param  array<string, string>  $c
     * @param  array<string, string>  $body
     */
    public function tokenRequest(array $c, array $body): Response
    {
        return Http::asForm()->acceptJson()->timeout(15)->withOptions(['allow_redirects' => false])
            ->post((string) config('orvya.google_drive.token_url'), ['client_id' => $c['clientId'], 'client_secret' => $c['clientSecret']] + $body);
    }
}
