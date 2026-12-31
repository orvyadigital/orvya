<?php

namespace App\Modules\Drive;

use App\Core\Context\Ctx;
use App\Core\Errors\AppError;
use App\Core\Errors\Errors;
use App\Core\Services\AuditService;
use App\Core\Services\PersonalAppSettings;
use App\Core\Services\PersonalOauth;
use App\Core\Support\Crypto;
use App\Models\BoxConnection;
use App\Models\DropboxConnection;
use App\Models\GoogleDriveConnection;
use App\Models\OneDriveConnection;
use Illuminate\Support\Carbon;

/**
 * Conexão de cada pessoa do escritório num serviço de arquivos (Google Drive, OneDrive, Dropbox ou Box): cada um conecta a
 * própria conta e só ele a usa. Os tokens ficam cifrados; o de acesso é renovado quando faltam cinco minutos.
 */
abstract class CloudConnections
{
    /** Chave do serviço na tentativa de conexão e na página de volta. */
    public const SERVICE = '';

    /** Nome do serviço na tela. */
    public const NAME = '';

    /** Começo das ações na auditoria. */
    public const AUDIT = '';

    /** @var class-string<GoogleDriveConnection|OneDriveConnection|DropboxConnection|BoxConnection> */
    protected const CONNECTION = GoogleDriveConnection::class;

    /** Retirar o acesso alcança só a conexão, e não a conta inteira no serviço: ao conectar de novo, a permissão anterior também sai. */
    protected const REVOKES_ONE = false;

    public function __construct(protected PersonalAppSettings $platform, protected PersonalOauth $oauth, protected AuditService $audit) {}

    /**
     * Endereço da janela de autorização do serviço.
     *
     * @param  array<string, string>  $creds
     * @param  array{state: string, nonce: string, challenge: string}  $p
     */
    abstract protected function authorizationUrl(array $creds, array $p): string;

    /** A pessoa deu o acesso aos arquivos? @param  list<string>  $scopes */
    abstract protected static function granted(array $scopes): bool;

    /** A conta que acabou de ser conectada. @param  array<string, mixed>  $t @return array{email: string, name: ?string} */
    abstract protected function account(array $t): array;

    /** @param  \Closure(?string): string  $token */
    abstract protected static function open(\Closure $token, \Closure $refused): CloudClient;

    /** Retira o acesso no serviço, quando ele permite. */
    protected function revoke(GoogleDriveConnection|OneDriveConnection|DropboxConnection|BoxConnection $c): void {}

    /** Ligado na plataforma, e para a própria pessoa. */
    private function available(): bool
    {
        return PersonalOauth::ownAccount() && $this->platform->enabled();
    }

    private function connection(): GoogleDriveConnection|OneDriveConnection|DropboxConnection|BoxConnection|null
    {
        return static::CONNECTION::query()->where('userId', Ctx::userId())->first();
    }

    /** @return array{enabled: bool, connected: bool, status: ?string, email: ?string, name: ?string, connectedAt: ?string} */
    public function status(): array
    {
        $enabled = $this->available();

        return PersonalOauth::status($enabled, $enabled ? $this->connection() : null);
    }

    protected function credentials(): array
    {
        return ($this->available() ? $this->platform->credentials() : null) ?? throw Errors::rule('DRIVE_UNAVAILABLE', 'O '.static::NAME.' não está disponível no momento.');
    }

    /** @return array{url: string} endereço da janela de autorização */
    public function start(): array
    {
        $creds = $this->credentials();

        return ['url' => $this->authorizationUrl($creds, $this->oauth->begin(static::SERVICE))];
    }

    /** Volta da janela: grava a conexão e devolve o caminho da página de resultado. */
    public function callback(array $q): string
    {
        return $this->oauth->complete(static::SERVICE, $q, $this->platform, function (array $creds, array $body, array $attempt): string {
            $t = $this->platform->exchange($creds, $body, self::reconnect());
            // A pessoa pode desmarcar o acesso aos arquivos no consentimento: sem ele, a conexão não serve.
            if (! static::granted(explode(' ', (string) ($t['scope'] ?? '')))) {
                return 'sem-acesso';
            }
            if (! is_string($t['access_token'] ?? null) || ! is_string($t['refresh_token'] ?? null)) {
                return 'falhou';
            }
            try {
                $account = $this->account($t);
            } catch (AppError $e) {
                return $e->errorCode === 'DRIVE_NOT_FOUND' ? 'sem-arquivos' : throw $e;
            }

            $old = null;
            $result = Ctx::runAsTenant($attempt['tenantId'], function () use ($attempt, $t, $account, &$old) {
                $old = static::REVOKES_ONE ? static::CONNECTION::query()->where('userId', $attempt['userId'])->first() : null;
                $c = static::CONNECTION::query()->updateOrCreate(['tenantId' => $attempt['tenantId'], 'userId' => $attempt['userId']], [
                    'email' => $account['email'], 'name' => $account['name'], 'status' => 'ACTIVE', 'connectedAt' => Carbon::now(),
                ] + PersonalOauth::tokens($t));
                $this->audit->log(['action' => static::AUDIT.'.connect', 'entity' => class_basename($c), 'entityId' => $c->id, 'after' => ['email' => $account['email']]]);

                return 'conectado';
            });
            // Com a conexão nova já gravada: a retirada é só um pedido ao serviço, que pode falhar.
            if ($old !== null && Crypto::tryDecrypt($old->refreshTokenEnc) !== $t['refresh_token']) {
                $this->revoke($old);
            }

            return $result;
        });
    }

    protected function active(): GoogleDriveConnection|OneDriveConnection|DropboxConnection|BoxConnection
    {
        $this->credentials();
        $c = $this->connection();
        if (! $c) {
            throw Errors::rule('DRIVE_NOT_CONNECTED', 'Conecte o seu '.static::NAME.' para continuar.');
        }
        if ($c->status !== 'ACTIVE') {
            throw self::reconnect();
        }

        return $c;
    }

    protected function accessToken(GoogleDriveConnection|OneDriveConnection|DropboxConnection|BoxConnection $c, ?string $failed = null): string
    {
        return PersonalOauth::accessToken($c, fn (array $body) => $this->platform->exchange($this->credentials(), $body, self::reconnect()), self::reconnect(), $failed);
    }

    private static function reconnect(): AppError
    {
        return Errors::rule('DRIVE_RECONNECT', 'Conecte o '.static::NAME.' de novo para continuar.');
    }

    public function client(): CloudClient
    {
        $c = $this->active();

        return static::open(fn (?string $failed) => $this->accessToken($c, $failed), static fn () => PersonalOauth::refused($c));
    }

    /** Uma página da janela de escolha. @param  array{folderId?: ?string, q?: ?string, next?: ?string}  $input */
    public function browse(array $input): array
    {
        return $this->client()->browse($input['folderId'] ?? null, (string) ($input['q'] ?? ''), $input['next'] ?? null);
    }

    /** Desconecta: retira o acesso no serviço, se ele permitir, e apaga os tokens. Pastas vinculadas e documentos ficam. */
    public function disconnect(): array
    {
        $c = PersonalOauth::ownAccount() ? $this->connection() : null;
        if ($c) {
            $this->revoke($c);
            $c->delete();
            $this->audit->log(['action' => static::AUDIT.'.disconnect', 'entity' => class_basename($c), 'entityId' => $c->id, 'before' => ['email' => $c->email]]);
        }

        return $this->status();
    }
}
