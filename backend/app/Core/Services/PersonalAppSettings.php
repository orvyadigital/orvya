<?php

namespace App\Core\Services;

use App\Core\Context\Ctx;
use App\Core\Errors\AppError;
use App\Core\Errors\Errors;
use App\Core\Support\Crypto;
use App\Core\Support\Js;
use App\Models\BoxConnection;
use App\Models\ChatgptConnection;
use App\Models\DropboxConnection;
use App\Models\GoogleDriveConnection;
use App\Models\OneDriveConnection;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Arr;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * Aplicativo do Orvya num serviço em que cada pessoa conecta a própria conta ({@see PersonalOauth}): as credenciais, com os
 * segredos cifrados, e o interruptor de Super Admin › Integrações. As variáveis de ambiente valem mais que o painel, e os
 * endereços do serviço vêm do config, nunca de um campo do painel. O que muda em cada serviço são as constantes, o que ele
 * salva e o teste das credenciais.
 */
abstract class PersonalAppSettings
{
    /** Chave em `global_settings`; o último teste fica em `<chave>.lastTest`. */
    public const SETTING_KEY = '';

    /** Nome do serviço na tela. */
    protected const NAME = '';

    /** Grupo em `config/orvya.php`. */
    protected const CONFIG = '';

    /** Caminho da volta do OAuth. */
    protected const CALLBACK = '';

    protected const NOT_CONFIGURED = '';

    /** @var class-string<ChatgptConnection|GoogleDriveConnection|OneDriveConnection|DropboxConnection|BoxConnection> */
    protected const CONNECTION = ChatgptConnection::class;

    /** @var array<string, string> credencial à vista => nome no config */
    protected const PLAIN = ['clientId' => 'client_id'];

    /** @var array<string, array{0: string, 1: string}> segredo => nome no config e campo com os 4 últimos caracteres */
    protected const SECRETS = ['clientSecret' => ['client_secret', 'secretLast4']];

    public function __construct(protected SettingsService $settings) {}

    /**
     * @param  array<string, mixed>  $input
     * @return array<string, mixed>
     */
    abstract public function save(array $input): array;

    /**
     * Pergunta ao serviço se ele aceita as credenciais.
     *
     * @param  array<string, string>  $creds
     * @return array{ok: bool, error?: string, code?: string}
     */
    abstract protected function check(array $creds): array;

    /**
     * Pedido ao endereço de tokens do serviço, com o aplicativo identificado.
     *
     * @param  array<string, string>  $c
     * @param  array<string, string>  $body
     */
    abstract public function tokenRequest(array $c, array $body): Response;

    /**
     * Troca o código ou o token de renovação por tokens novos.
     *
     * @param  array<string, string>  $creds
     * @param  array<string, string>  $body
     * @param  AppError  $reconnect  o erro para quando o serviço recusa a conta
     * @return array<string, mixed>
     */
    public function exchange(array $creds, array $body, AppError $reconnect): array
    {
        $unavailable = Errors::upstream('Não foi possível falar com o '.static::NAME.'. Tente de novo em instantes.');
        try {
            $r = $this->tokenRequest($creds, $body);
        } catch (ConnectionException) {
            throw $unavailable;
        }
        if (! $r->successful()) {
            // `unauthorized_client`: a conexão foi feita com outro Client ID, trocado depois no painel. Os `_required` são da Microsoft,
            // quando a empresa passa a exigir outra confirmação.
            $error = self::errorCode($r);
            throw in_array($error, ['invalid_grant', 'unauthorized_client', 'interaction_required', 'consent_required'], true) || str_starts_with($error, 'refresh_token_') ? $reconnect : $unavailable;
        }

        return (array) $r->json();
    }

    /** O código do erro do endereço de tokens, que vem como texto (RFC 6749) ou dentro de um objeto (`{"error":{"code":…}}`). */
    protected static function errorCode(Response $r): string
    {
        $error = $r->json('error');
        $code = is_array($error) ? ($error['code'] ?? null) : $error;

        return is_scalar($code) ? (string) $code : '';
    }

    public static function redirectUri(): string
    {
        return rtrim((string) config('orvya.app_url'), '/').static::CALLBACK;
    }

    /** @return array<string, string> */
    private static function env(): array
    {
        $keys = static::PLAIN + array_map(static fn (array $s) => $s[0], static::SECRETS);

        return array_map(static fn (string $k) => (string) config('orvya.'.static::CONFIG.".$k"), $keys);
    }

    /** Todas as credenciais estão no ambiente? */
    public static function fromEnv(): bool
    {
        return array_all(self::env(), static fn (string $v) => $v !== '');
    }

    /** @return array<string, mixed> */
    private function stored(): array
    {
        $value = $this->settings->get(static::SETTING_KEY, []);

        return is_array($value) ? $value : [];
    }

    /** @return array<string, string>|null null: desligado ou incompleto */
    public function credentials(bool $evenOff = false): ?array
    {
        if (self::fromEnv()) {
            return self::env();
        }
        $s = $this->stored();
        if (! $evenOff && empty($s['enabled'])) {
            return null;
        }
        $creds = [];
        foreach (array_keys(static::PLAIN) as $field) {
            $creds[$field] = (string) ($s[$field] ?? '');
        }
        try {
            foreach (array_keys(static::SECRETS) as $field) {
                $creds[$field] = empty($s["{$field}Enc"]) ? '' : Crypto::decrypt($s["{$field}Enc"]);
            }
        } catch (Throwable) {
            Log::warning('['.static::NAME.'] Segredo do aplicativo não pôde ser decifrado (ENCRYPTION_KEY trocada?).');

            return null;
        }

        return in_array('', $creds, true) ? null : $creds;
    }

    public function enabled(): bool
    {
        return $this->credentials() !== null;
    }

    // ------------------------------------------------------------------ Super Admin › Integrações

    /** @return array<string, mixed> */
    public function view(): array
    {
        $s = $this->stored();
        $env = self::fromEnv();

        return [
            'source' => $env ? 'env' : (! empty($s['clientId']) ? 'db' : null),
            'enabled' => $env || ! empty($s['enabled']),
            'active' => $this->enabled(),
            ...array_map(static fn (string $k) => $env ? config('orvya.'.static::CONFIG.".$k") : null, static::PLAIN),
            ...($env ? [] : array_intersect_key($s, static::PLAIN)),
            ...(static::SECRETS ? ['secretMasked' => $this->masked('clientSecret', 'Definido por variável de ambiente')] : []),
            'redirectUri' => self::redirectUri(),
            'lastTest' => $this->settings->get(static::SETTING_KEY.'.lastTest'),
            'connections' => $this->connections(),
        ];
    }

    /** @return array{active: int, reconnect: int} pessoas conectadas e as que precisam conectar de novo */
    protected function connections(): array
    {
        $byStatus = static::CONNECTION::admin()->selectRaw('status, count(*) as total')->groupBy('status')->pluck('total', 'status');

        return ['active' => (int) ($byStatus['ACTIVE'] ?? 0), 'reconnect' => (int) $byStatus->except('ACTIVE')->sum()];
    }

    protected function masked(string $secret, string $fromEnv): ?string
    {
        $s = $this->stored();

        return self::fromEnv() ? $fromEnv : (! empty($s["{$secret}Enc"]) ? '••••'.($s[static::SECRETS[$secret][1]] ?? '') : null);
    }

    /** O que está salvo, para alterar pelo painel: recusa quando o ambiente é quem define. */
    private function editable(): array
    {
        if (self::fromEnv()) {
            throw Errors::conflict('SETTING_FROM_ENV', 'O '.static::NAME.' está definido por variável de ambiente.');
        }

        return $this->stored();
    }

    /**
     * Começa a gravação das credenciais: o que está salvo e os segredos digitados (em branco, vale o salvo, que é do Client ID
     * salvo com ele; sem nenhum, é erro com a mensagem do campo).
     *
     * @param  array<string, mixed>  $input
     * @param  array<string, string>  $missing
     * @return array{0: array<string, mixed>, 1: array<string, string>}
     */
    protected function begin(array $input, array $missing): array
    {
        $cur = $this->editable();
        app(RateLimitService::class)->hit('sa:sensitive:'.Ctx::get()->userId, 10, 600);
        $typed = [];
        foreach ($missing as $field => $message) {
            $value = Js::trim((string) ($input[$field] ?? ''));
            if ($value !== '') {
                $typed[$field] = $value;
            } elseif (empty($cur["{$field}Enc"])) {
                throw Errors::field($field, $message);
            } elseif ($field === 'clientSecret' && ($cur['clientId'] ?? null) !== $input['clientId']) {
                throw Errors::field($field, 'O Client ID mudou: informe o segredo dele.');
            }
        }

        return [$cur, $typed];
    }

    /**
     * Grava as credenciais, com os segredos cifrados. Se elas mudaram, o último teste passa a ser o feito ao salvar, ou nenhum.
     *
     * @param  array<string, mixed>  $cur
     * @param  array<string, string>  $typed
     * @param  array<string, mixed>  $input
     * @param  array<string, mixed>  $audit
     * @param  array{ok: bool, error?: string, code?: string}|null  $test
     */
    protected function store(array $cur, array $typed, bool $enabled, array $input, array $audit, ?array $test = null): array
    {
        $value = ['enabled' => $enabled] + Arr::only($input, array_keys(static::PLAIN));
        foreach (static::SECRETS as $field => [, $last4]) {
            $new = $typed[$field] ?? null;
            $value["{$field}Enc"] = $new !== null ? Crypto::encrypt($new) : $cur["{$field}Enc"];
            $value[$last4] = $new !== null ? substr($new, -4) : ($cur[$last4] ?? null);
        }
        if (isset($typed['clientSecret']) || ($cur['clientId'] ?? null) !== $input['clientId']) {
            $this->saveTest($test);
        }

        return $this->write('integration.update', $cur, $value, $audit + ['clientId' => $input['clientId']] + array_fill_keys(array_keys($typed), '[REDACTED]'));
    }

    /**
     * @param  array<string, mixed>  $before
     * @param  array<string, mixed>  $after
     */
    private function write(string $action, array $before, mixed $value, array $after): array
    {
        $this->settings->set(static::SETTING_KEY, $value, Ctx::get()->userId);
        app(AuditService::class)->log(['action' => $action, 'entity' => 'GlobalSetting', 'entityId' => static::SETTING_KEY, 'tenantId' => null,
            'before' => ['enabled' => (bool) ($before['enabled'] ?? false), 'clientId' => $before['clientId'] ?? null], 'after' => $after]);

        return $this->view();
    }

    public function remove(): array
    {
        $cur = $this->editable();
        $this->settings->remove(static::SETTING_KEY.'.lastTest');

        return $this->write('integration.update', $cur, new \stdClass, ['enabled' => false]);
    }

    public function setEnabled(bool $enabled): array
    {
        $cur = $this->editable();
        if ($enabled && $this->credentials(true) === null) {
            throw Errors::rule(static::NOT_CONFIGURED, 'Informe as credenciais antes de ligar o '.static::NAME.'.');
        }

        return $this->write('integration.toggle', $cur, ['enabled' => $enabled] + $cur, ['enabled' => $enabled]);
    }

    /** @return array{ok: bool, error?: string, code?: string} */
    public function test(): array
    {
        $c = $this->credentials(true);
        if (! $c) {
            return ['ok' => false, 'error' => static::NAME.' não configurado.', 'code' => static::NOT_CONFIGURED];
        }
        $r = $this->check($c);
        $this->saveTest($r);

        return $r;
    }

    /** @param array{ok: bool, error?: string, code?: string}|null $r null: as credenciais de agora não foram testadas */
    private function saveTest(?array $r): void
    {
        $key = static::SETTING_KEY.'.lastTest';
        if ($r === null) {
            $this->settings->remove($key);
        } else {
            $this->settings->set($key, Arr::only($r, ['ok', 'error']) + ['at' => Carbon::now()->toIso8601String()]);
        }
    }
}
