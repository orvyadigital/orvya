<?php

namespace App\Modules\WhatsApp;

use GuzzleHttp\Exception\ConnectException;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\PendingRequest;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Http;

/** Cliente da Graph API para os números dos escritórios. Toda falha vira MetaException, sem o token nem o segredo. */
class MetaClient
{
    public const VERSION = 'v27.0';

    public const BASE_URL = 'https://graph.facebook.com/'.self::VERSION;

    private const PHONE_FIELDS = 'id,display_phone_number,verified_name,quality_rating,status,platform_type,is_on_biz_app,webhook_configuration';

    /** Limite de arquivo que passa pela memória do processo (baixar e enviar). */
    public const MAX_MEDIA_BYTES = 64 * 1024 * 1024;

    public function __construct(private string $appId, #[\SensitiveParameter] private string $appSecret, #[\SensitiveParameter] private ?string $token = null) {}

    public function withToken(#[\SensitiveParameter] string $token): self
    {
        return new self($this->appId, $this->appSecret, $token);
    }

    private function http(int $timeout = 20): PendingRequest
    {
        $http = Http::baseUrl(self::BASE_URL)->acceptJson()->connectTimeout(10)->timeout($timeout)->withHeaders(['User-Agent' => 'Orvya']);

        // Toda chamada com token leva a prova dele, exigida quando o aplicativo ativa "Exigir chave secreta".
        return $this->token === null ? $http : $http->withToken($this->token)->withQueryParameters(['appsecret_proof' => hash_hmac('sha256', $this->token, $this->appSecret)]);
    }

    /**
     * @param  callable(): Response  $call
     * @return array<string, mixed>
     */
    private function send(callable $call, bool $message = false): array
    {
        try {
            $res = $call();
        } catch (ConnectionException $e) {
            // Conexão que nem abriu: nada chegou à Meta. Depois dela, a mensagem pode ter saído.
            throw new MetaException('Sem resposta da Graph API.', unconfirmed: $message && ! $e->getPrevious() instanceof ConnectException);
        }
        if (! $res->successful()) {
            $e = $res->json('error');
            $e = is_array($e) ? $e : [];
            $details = $e['error_data']['details'] ?? null;
            $text = trim((string) ($e['message'] ?? 'HTTP '.$res->status()).(is_string($details) ? ' — '.$details : ''));
            throw new MetaException(
                mb_substr(str_replace(array_filter([$this->token, $this->appSecret]), '••••', $text), 0, 500),
                isset($e['code']) ? (int) $e['code'] : null, isset($e['error_subcode']) ? (int) $e['error_subcode'] : null,
                $res->status(), $message && in_array($res->status(), [504, 520, 524], true),
            );
        }
        $json = $res->json();

        return is_array($json) ? $json : [];
    }

    /** @param array<string, mixed> $query @return array<string, mixed> */
    private function get(string $path, array $query = []): array
    {
        return $this->send(fn () => $this->http()->withQueryParameters($query)->get($path));
    }

    /** @param array<string, mixed> $data @return array<string, mixed> */
    private function post(string $path, array $data = [], bool $message = false): array
    {
        return $this->send(fn () => $this->http()->asJson()->post($path, $data === [] ? new \stdClass : $data), $message);
    }

    // ---------------------------------------------------------------- aplicativo e token

    public function appToken(): string
    {
        return (string) ($this->send(fn () => $this->http()->asForm()->post('/oauth/access_token', ['client_id' => $this->appId, 'client_secret' => $this->appSecret, 'grant_type' => 'client_credentials']))['access_token'] ?? '');
    }

    /** Endereço geral dos eventos do WhatsApp no aplicativo e os campos assinados, ou null sem assinatura. @return array{url: string, fields: list<string>}|null */
    public function appWebhook(): ?array
    {
        foreach ((array) ($this->send(fn () => $this->http()->withQueryParameters(['access_token' => $this->appId.'|'.$this->appSecret])->get("/{$this->appId}/subscriptions"))['data'] ?? []) as $s) {
            if (is_array($s) && ($s['object'] ?? null) === 'whatsapp_business_account' && ($s['active'] ?? true)) {
                $fields = array_map(static fn ($f) => is_array($f) ? (string) ($f['name'] ?? '') : (string) $f, (array) ($s['fields'] ?? []));

                return ['url' => (string) ($s['callback_url'] ?? ''), 'fields' => array_values(array_filter($fields))];
            }
        }

        return null;
    }

    /** Troca o endereço geral. A Meta confere o novo na hora, com o token de verificação, e a lista de campos substitui a anterior. @param list<string> $fields */
    public function setAppWebhook(string $callbackUrl, #[\SensitiveParameter] string $verifyToken, array $fields): void
    {
        $this->send(fn () => $this->http(40)->asForm()->post("/{$this->appId}/subscriptions", [
            'object' => 'whatsapp_business_account', 'callback_url' => $callbackUrl, 'verify_token' => $verifyToken,
            'fields' => implode(',', $fields), 'access_token' => $this->appId.'|'.$this->appSecret,
        ]));
    }

    /** Troca o código da janela da Meta (vale poucos minutos, uma vez) pelo token do escritório. */
    public function exchange(#[\SensitiveParameter] string $code): string
    {
        return (string) ($this->send(fn () => $this->http()->asForm()->post('/oauth/access_token', ['client_id' => $this->appId, 'client_secret' => $this->appSecret, 'code' => $code]))['access_token'] ?? '');
    }

    /** @return array{valid: bool, appId: string, scopes: list<string>, wabaIds: list<string>} */
    public function inspect(#[\SensitiveParameter] string $token): array
    {
        $d = (array) ($this->send(fn () => $this->http()->withQueryParameters(['input_token' => $token, 'access_token' => $this->appId.'|'.$this->appSecret])->get('/debug_token'))['data'] ?? []);
        $wabas = [];
        foreach ((array) ($d['granular_scopes'] ?? []) as $g) {
            if (is_array($g) && in_array($g['scope'] ?? null, ['whatsapp_business_management', 'whatsapp_business_messaging'], true)) {
                array_push($wabas, ...array_map('strval', (array) ($g['target_ids'] ?? [])));
            }
        }

        return [
            'valid' => (bool) ($d['is_valid'] ?? false), 'appId' => (string) ($d['app_id'] ?? ''),
            'scopes' => array_values(array_map('strval', (array) ($d['scopes'] ?? []))), 'wabaIds' => array_values(array_unique($wabas)),
        ];
    }

    // ---------------------------------------------------------------- conta e número

    /** @return list<array<string, mixed>> */
    public function phones(string $wabaId): array
    {
        return array_values((array) ($this->get("/$wabaId/phone_numbers", ['fields' => self::PHONE_FIELDS, 'limit' => 100])['data'] ?? []));
    }

    /** @return array<string, mixed> */
    public function phone(string $phoneNumberId): array
    {
        return $this->get("/$phoneNumberId", ['fields' => self::PHONE_FIELDS]);
    }

    /** Endereço próprio que a conta já usa neste aplicativo (outro sistema ligado a ela), ou null. */
    public function wabaOverride(string $wabaId): ?string
    {
        foreach ((array) ($this->get("/$wabaId/subscribed_apps")['data'] ?? []) as $app) {
            if (is_array($app) && (string) ($app['whatsapp_business_api_data']['id'] ?? '') === $this->appId) {
                $url = $app['override_callback_uri'] ?? null;

                return is_string($url) && $url !== '' ? $url : null;
            }
        }

        return null;
    }

    public function subscribe(string $wabaId, string $callbackUrl, #[\SensitiveParameter] string $verifyToken): void
    {
        $this->post("/$wabaId/subscribed_apps", ['override_callback_uri' => $callbackUrl, 'verify_token' => $verifyToken]);
    }

    public function unsubscribe(string $wabaId): void
    {
        $this->send(fn () => $this->http()->delete("/$wabaId/subscribed_apps"));
    }

    /** Ativa o número na Cloud API. Nunca na coexistência: desligaria o aplicativo do celular. */
    public function register(string $phoneNumberId, #[\SensitiveParameter] string $pin): void
    {
        $this->post("/$phoneNumberId/register", ['messaging_product' => 'whatsapp', 'pin' => $pin]);
    }

    /** Pede à Meta os contatos (`smb_app_state_sync`) ou o histórico (`history`) do celular; uma vez cada, em até 24 h. */
    public function syncApp(string $phoneNumberId, string $type): void
    {
        $this->post("/$phoneNumberId/smb_app_data", ['messaging_product' => 'whatsapp', 'sync_type' => $type]);
    }

    // ---------------------------------------------------------------- mensagens

    /** @param array<string, mixed> $payload @return array{wamid: string, waId: ?string, bsuid: ?string} */
    public function message(string $phoneNumberId, array $payload): array
    {
        $r = $this->post("/$phoneNumberId/messages", ['messaging_product' => 'whatsapp', 'recipient_type' => 'individual'] + $payload, true);
        $id = (string) ($r['messages'][0]['id'] ?? '');
        if ($id === '') {
            throw new MetaException('Resposta sem o ID da mensagem.', unconfirmed: true);
        }

        return ['wamid' => $id, 'waId' => isset($r['contacts'][0]['wa_id']) ? (string) $r['contacts'][0]['wa_id'] : null, 'bsuid' => isset($r['contacts'][0]['user_id']) ? (string) $r['contacts'][0]['user_id'] : null];
    }

    public function markRead(string $phoneNumberId, string $wamid): void
    {
        $this->post("/$phoneNumberId/messages", ['messaging_product' => 'whatsapp', 'status' => 'read', 'message_id' => $wamid]);
    }

    /** Bloqueia ou desbloqueia quem escreve ao número. A Meta responde por pessoa: a recusa vem dentro de uma resposta 200. */
    public function block(string $phoneNumberId, ?string $waId, ?string $bsuid, bool $blocked): void
    {
        $data = ['messaging_product' => 'whatsapp', 'block_users' => [$waId !== null ? ['user' => $waId] : ['user_id' => $bsuid]]];
        $r = $this->send(fn () => $blocked ? $this->http()->asJson()->post("/$phoneNumberId/block_users", $data) : $this->http()->asJson()->delete("/$phoneNumberId/block_users", $data));
        $failed = $r['block_users']['failed_users'][0] ?? null;
        if (is_array($failed)) {
            $e = (array) ($failed['errors'][0] ?? []);
            throw new MetaException(mb_substr((string) ($e['message'] ?? 'A Meta recusou o bloqueio.'), 0, 500), isset($e['code']) ? (int) $e['code'] : null, httpStatus: 400);
        }
    }

    /** @return string ID do arquivo na Meta */
    public function upload(string $phoneNumberId, string $bytes, string $mime, string $name): string
    {
        $r = $this->send(fn () => $this->http(120)->attach('file', $bytes, $name, ['Content-Type' => $mime])->post("/$phoneNumberId/media", ['messaging_product' => 'whatsapp', 'type' => $mime]));

        return (string) ($r['id'] ?? '') ?: throw new MetaException('Resposta sem o ID do arquivo.');
    }

    /** @return array{bytes: string, mime: string} */
    public function download(string $mediaId): array
    {
        $info = $this->get("/$mediaId");
        $url = (string) ($info['url'] ?? '');
        $host = (string) parse_url($url, PHP_URL_HOST);
        // O token vai junto no download: só para os endereços da própria Meta.
        if (parse_url($url, PHP_URL_SCHEME) !== 'https' || ! preg_match('/(^|\.)(fbsbx\.com|facebook\.com|fbcdn\.net|whatsapp\.net|whatsapp\.com)$/D', $host)) {
            throw new MetaException('Endereço de arquivo inesperado.', httpStatus: 400);
        }
        if ((int) ($info['file_size'] ?? 0) > self::MAX_MEDIA_BYTES) {
            throw new MetaException('Arquivo acima do limite.', httpStatus: 413);
        }
        try {
            $res = Http::withToken((string) $this->token)->withHeaders(['User-Agent' => 'Orvya'])->withoutRedirecting()->connectTimeout(10)->timeout(120)->get($url);
        } catch (ConnectionException) {
            throw new MetaException('Sem resposta no download do arquivo.');
        }
        if (! $res->successful()) {
            throw new MetaException('Download recusado: HTTP '.$res->status(), httpStatus: $res->status());
        }

        return ['bytes' => $res->body(), 'mime' => (string) ($info['mime_type'] ?? $res->header('Content-Type'))];
    }

    // ---------------------------------------------------------------- modelos

    /** @return list<array<string, mixed>> */
    public function templates(string $wabaId): array
    {
        $all = [];
        $after = null;
        for ($page = 0; $page < 20; $page++) {
            $r = $this->get("/$wabaId/message_templates", array_filter(['fields' => 'id,name,language,status,category,parameter_format,components,rejected_reason', 'limit' => 100, 'after' => $after]));
            array_push($all, ...array_values((array) ($r['data'] ?? [])));
            $after = $r['paging']['cursors']['after'] ?? null;
            if (! $after || empty($r['paging']['next'])) {
                break;
            }
        }

        return $all;
    }

    /** @param array<string, mixed> $payload @return array<string, mixed> */
    public function createTemplate(string $wabaId, array $payload): array
    {
        return $this->post("/$wabaId/message_templates", $payload);
    }

    public function deleteTemplate(string $wabaId, string $name, string $id): void
    {
        $this->send(fn () => $this->http()->withQueryParameters(['name' => $name, 'hsm_id' => $id])->delete("/$wabaId/message_templates"));
    }
}
