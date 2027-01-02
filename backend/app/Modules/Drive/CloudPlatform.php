<?php

namespace App\Modules\Drive;

use App\Core\Errors\Errors;
use App\Core\Services\PersonalAppSettings;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Http;

/** Aplicativo do Orvya no Dropbox ou no Box: só a chave (Client ID) e o segredo, nas variáveis ou em Super Admin › Integrações. */
abstract class CloudPlatform extends PersonalAppSettings
{
    /** As permissões pedidas ao conectar. */
    public const SCOPE = '';

    protected const INVALID_CLIENT = 'CLOUD_INVALID_CLIENT';

    /** @return array<string, mixed> */
    public function view(): array
    {
        return parent::view() + ['scopes' => explode(' ', static::SCOPE)];
    }

    /** @param array{enabled: bool, clientId: string, clientSecret?: ?string} $input */
    public function save(array $input): array
    {
        [$cur, $typed] = $this->begin($input, ['clientSecret' => 'Informe o segredo do aplicativo.']);
        $t = null;
        if (isset($typed['clientSecret']) && $input['enabled']) {
            $t = $this->check(['clientId' => $input['clientId'], 'clientSecret' => $typed['clientSecret']]);
            if (! $t['ok'] && ($t['code'] ?? null) === self::INVALID_CLIENT) {
                throw Errors::field('clientSecret', (string) $t['error']);
            }
        }

        return $this->store($cur, $typed, $input['enabled'], $input, ['enabled' => $input['enabled']], $t);
    }

    public function tokenRequest(array $c, array $body): Response
    {
        return Http::asForm()->acceptJson()->timeout(15)->withOptions(['allow_redirects' => false])
            ->post((string) config('orvya.'.static::CONFIG.'.token_url'), ['client_id' => $c['clientId'], 'client_secret' => $c['clientSecret']] + $body);
    }

    /** @return array{ok: bool, error?: string, code?: string} */
    protected static function result(bool $ok, bool $invalid): array
    {
        return match (true) {
            $ok => ['ok' => true],
            $invalid => ['ok' => false, 'error' => 'O '.static::NAME.' não reconheceu o aplicativo. Copie de novo a chave e o segredo.', 'code' => self::INVALID_CLIENT],
            default => ['ok' => false, 'error' => 'O '.static::NAME.' não respondeu como esperado. Tente de novo em alguns minutos.', 'code' => 'CLOUD_ERROR'],
        };
    }
}
