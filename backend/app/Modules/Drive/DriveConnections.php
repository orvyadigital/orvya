<?php

namespace App\Modules\Drive;

use App\Core\Context\Ctx;
use App\Core\Errors\AppError;
use App\Core\Errors\Errors;
use App\Core\Services\AuditService;
use App\Core\Services\PersonalOauth;
use App\Core\Support\Crypto;
use App\Models\GoogleDriveConnection;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * Conexão do Google Drive de cada pessoa do escritório: cada um conecta a própria conta e só ele a usa. Os tokens ficam
 * cifrados; o de acesso vale cerca de uma hora e é renovado quando faltam cinco minutos.
 */
class DriveConnections
{
    private const SERVICE = 'google-drive';

    public const RESULT_PATH = '/app/conexao/google-drive';

    public function __construct(private DrivePlatform $platform, private PersonalOauth $oauth, private AuditService $audit) {}

    /** Ligado na plataforma, e para a própria pessoa: quem acessa como outra nunca usa a conta dela. */
    private function available(): bool
    {
        return Ctx::get()->impersonatedBy === null && $this->platform->enabled();
    }

    private function connection(): ?GoogleDriveConnection
    {
        return GoogleDriveConnection::query()->where('userId', Ctx::userId())->first();
    }

    /** @return array{enabled: bool, connected: bool, status: ?string, email: ?string, name: ?string, connectedAt: ?string} */
    public function status(): array
    {
        $enabled = $this->available();
        $c = $enabled ? $this->connection() : null;

        return [
            'enabled' => $enabled, 'connected' => $c?->status === 'ACTIVE', 'status' => $c?->status,
            'email' => $c?->email, 'name' => $c?->name, 'connectedAt' => $c?->connectedAt?->toIso8601String(),
        ];
    }

    private function credentials(): array
    {
        return ($this->available() ? $this->platform->credentials() : null) ?? throw Errors::rule('DRIVE_UNAVAILABLE', 'O Google Drive não está disponível no momento.');
    }

    /** @return array{url: string} endereço da janela de autorização do Google */
    public function start(): array
    {
        $creds = $this->credentials();
        $p = $this->oauth->begin(self::SERVICE);
        $query = [
            'client_id' => $creds['clientId'], 'redirect_uri' => DrivePlatform::redirectUri(), 'response_type' => 'code', 'scope' => DrivePlatform::SCOPE,
            'state' => $p['state'], 'code_challenge' => $p['challenge'], 'code_challenge_method' => 'S256',
            // `offline` com `consent`: o Google só devolve o token de renovação quando pede o consentimento.
            'access_type' => 'offline', 'prompt' => 'select_account consent',
        ];

        return ['url' => config('orvya.google_drive.auth_url').'?'.http_build_query($query, '', '&', PHP_QUERY_RFC3986)];
    }

    /** Volta da janela: grava a conexão e devolve o caminho da página de resultado, sem código nem token no endereço. */
    public function callback(array $q): string
    {
        $result = static fn (string $code) => self::RESULT_PATH.'?resultado='.$code;
        $attempt = $this->oauth->finish(self::SERVICE, $q['state'] ?? null);
        if (is_string($attempt)) {
            return $result($attempt);
        }
        if (isset($q['error'])) {
            return $result($q['error'] === 'access_denied' ? 'cancelado' : 'falhou');
        }
        $creds = $this->platform->credentials();
        if (! $creds || ! is_string($q['code'] ?? null)) {
            return $result($creds ? 'falhou' : 'indisponivel');
        }
        try {
            $t = $this->token($creds, ['grant_type' => 'authorization_code', 'code' => $q['code'], 'code_verifier' => $attempt['verifier'], 'redirect_uri' => DrivePlatform::redirectUri()]);
            // A pessoa pode desmarcar o acesso ao Drive no consentimento: sem ele, a conexão não serve.
            if (! in_array(DrivePlatform::SCOPE, explode(' ', (string) ($t['scope'] ?? '')), true)) {
                return $result('sem-acesso');
            }
            if (! is_string($t['access_token'] ?? null) || ! is_string($t['refresh_token'] ?? null)) {
                return $result('falhou');
            }
            $account = (new DriveClient(static fn () => $t['access_token']))->account();

            return Ctx::runAsTenant($attempt['tenantId'], function () use ($attempt, $t, $account, $result) {
                $c = GoogleDriveConnection::query()->updateOrCreate(['tenantId' => $attempt['tenantId'], 'userId' => $attempt['userId']], [
                    'email' => $account['email'], 'name' => $account['name'], 'status' => 'ACTIVE', 'refreshTokenEnc' => Crypto::encrypt($t['refresh_token']),
                    'accessTokenEnc' => Crypto::encrypt($t['access_token']), 'accessTokenExpiresAt' => Carbon::now()->addSeconds((int) ($t['expires_in'] ?? 3000)), 'connectedAt' => Carbon::now(),
                ]);
                $this->audit->log(['action' => 'drive.connect', 'entity' => 'GoogleDriveConnection', 'entityId' => $c->id, 'after' => ['email' => $account['email']]]);

                return $result('conectado');
            });
        } catch (Throwable $e) {
            Log::warning('[Google Drive] Conexão não concluída: '.($e instanceof AppError ? $e->errorCode : get_class($e)));

            return $result('falhou');
        }
    }

    /** @param array<string, string> $body @return array<string, mixed> */
    private function token(array $creds, array $body): array
    {
        $r = Http::asForm()->acceptJson()->timeout(15)->withOptions(['allow_redirects' => false])
            ->post((string) config('orvya.google_drive.token_url'), ['client_id' => $creds['clientId'], 'client_secret' => $creds['clientSecret']] + $body);
        if (! $r->successful()) {
            // `unauthorized_client`: a conexão foi feita com outro Client ID, trocado depois no painel.
            throw in_array($r->json('error'), ['invalid_grant', 'unauthorized_client'], true)
                ? Errors::rule('DRIVE_RECONNECT', 'Conecte o Google Drive de novo para continuar.')
                : Errors::upstream('Não foi possível falar com o Google Drive. Tente de novo em instantes.');
        }

        return (array) $r->json();
    }

    private function active(): GoogleDriveConnection
    {
        $this->credentials();
        $c = $this->connection();
        if (! $c) {
            throw Errors::rule('DRIVE_NOT_CONNECTED', 'Conecte o seu Google Drive para continuar.');
        }
        if ($c->status !== 'ACTIVE') {
            throw Errors::rule('DRIVE_RECONNECT', 'Conecte o Google Drive de novo para continuar.');
        }

        return $c;
    }

    private function accessToken(GoogleDriveConnection $c, bool $fresh = false): string
    {
        if (! $fresh && $c->accessTokenEnc && $c->accessTokenExpiresAt?->gt(Carbon::now()->addMinutes(5))) {
            return Crypto::decrypt($c->accessTokenEnc);
        }
        try {
            $t = $this->token($this->credentials(), ['grant_type' => 'refresh_token', 'refresh_token' => Crypto::decrypt($c->refreshTokenEnc)]);
        } catch (AppError $e) {
            if ($e->errorCode === 'DRIVE_RECONNECT') {
                // Acesso retirado na conta Google, ou vencido: a pessoa conecta de novo.
                $c->update(['status' => 'RECONNECT_REQUIRED', 'accessTokenEnc' => null]);
            }
            throw $e;
        }
        $c->update(['accessTokenEnc' => Crypto::encrypt((string) $t['access_token']), 'accessTokenExpiresAt' => Carbon::now()->addSeconds((int) ($t['expires_in'] ?? 3000))]);

        return (string) $t['access_token'];
    }

    public function client(): DriveClient
    {
        $c = $this->active();

        return new DriveClient(fn (bool $fresh = false) => $this->accessToken($c, $fresh));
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

    /** Desconecta: retira o acesso no Google (se ele responder) e apaga os tokens. Pastas vinculadas e documentos ficam. */
    public function disconnect(): array
    {
        $c = Ctx::get()->impersonatedBy === null ? $this->connection() : null;
        if ($c) {
            self::revoke($c);
            $c->delete();
            $this->audit->log(['action' => 'drive.disconnect', 'entity' => 'GoogleDriveConnection', 'entityId' => $c->id, 'before' => ['email' => $c->email]]);
        }

        return $this->status();
    }

    private static function revoke(GoogleDriveConnection $c): void
    {
        try {
            Http::asForm()->timeout(8)->withOptions(['allow_redirects' => false])->post((string) config('orvya.google_drive.revoke_url'), ['token' => Crypto::decrypt($c->refreshTokenEnc)]);
        } catch (Throwable) {
            Log::info('[Google Drive] O Google não respondeu à retirada do acesso.');
        }
    }
}
