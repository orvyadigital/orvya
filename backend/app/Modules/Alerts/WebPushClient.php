<?php

namespace App\Modules\Alerts;

use App\Core\Services\SettingsService;
use App\Core\Support\Crypto;
use App\Models\WebPushSubscription;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use RuntimeException;

/**
 * Notificações push no navegador (Web Push): o conteúdo vai cifrado para o navegador da pessoa (RFC 8291) e o servidor
 * do navegador, que só o repassa, confere quem envia pela assinatura (VAPID, RFC 8292). O par de chaves é da instalação:
 * nasce no `orvya:setup` e fica em GlobalSetting, com a chave privada cifrada. Trocá-lo desliga todos os navegadores.
 */
class WebPushClient
{
    public const SETTING = 'push.web';

    /** Mensagem que não chegou nesse tempo (computador desligado) já não interessa como notificação. */
    private const TTL = 12 * 3600;

    /** Servidores de push dos navegadores: o endereço vem do navegador da pessoa e o Orvya não chama nenhum outro. */
    private const HOSTS = '/^(fcm\.googleapis\.com|(?:[a-z0-9-]+\.)*push\.services\.mozilla\.com|(?:[a-z0-9-]+\.)*push\.apple\.com|(?:[a-z0-9-]+\.)*notify\.windows\.com)$/D';

    /** Início fixo de uma chave pública P-256 em DER; os 65 bytes do ponto vêm em seguida. */
    private const SPKI = '3059301306072a8648ce3d020106082a8648ce3d030107034200';

    public function __construct(private SettingsService $settings) {}

    public static function allowed(string $endpoint): bool
    {
        $url = parse_url($endpoint);

        return is_array($url) && ($url['scheme'] ?? '') === 'https' && ! isset($url['user']) && ! isset($url['port']) && preg_match(self::HOSTS, strtolower((string) ($url['host'] ?? ''))) === 1;
    }

    public function publicKey(): ?string
    {
        $key = ((array) $this->settings->get(self::SETTING, []))['publicKey'] ?? null;

        return is_string($key) && $key !== '' ? $key : null;
    }

    /** Uma vez por instalação, no `orvya:setup`, que roda sozinho. */
    public function ensureKeys(): void
    {
        if ($this->publicKey() !== null) {
            return;
        }
        [$pem, $public] = self::newKey();
        $this->settings->set(self::SETTING, ['publicKey' => self::b64($public), 'privateKeyEnc' => Crypto::encrypt($pem)]);
    }

    /**
     * @param  array<string, mixed>  $payload
     * @return 'sent'|'gone'|'failed' `gone`: o navegador cancelou, e a inscrição deve sair
     */
    public function send(WebPushSubscription $s, array $payload, string $topic): string
    {
        $stored = (array) $this->settings->get(self::SETTING, []);
        if (empty($stored['publicKey']) || empty($stored['privateKeyEnc']) || ! self::allowed($s->endpoint)) {
            return 'failed';
        }
        $body = self::encrypt((string) json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR), self::raw($s->p256dh), self::raw($s->auth));
        $token = self::token((string) parse_url($s->endpoint, PHP_URL_HOST), Crypto::decrypt($stored['privateKeyEnc']));
        try {
            $res = Http::withoutRedirecting()->connectTimeout(5)->timeout(10)->withHeaders([
                'Authorization' => 'vapid t='.$token.', k='.$stored['publicKey'], 'TTL' => (string) self::TTL, 'Urgency' => 'high',
                // Com o navegador fechado, só a última de cada conversa espera.
                'Topic' => substr((string) preg_replace('/[^A-Za-z0-9_-]/', '', $topic), 0, 32), 'Content-Encoding' => 'aes128gcm',
            ])->withBody($body, 'application/octet-stream')->post($s->endpoint);
        } catch (ConnectionException) {
            Log::warning('Push do navegador sem resposta.');

            return 'failed';
        }
        if ($res->successful()) {
            return 'sent';
        }
        if (in_array($res->status(), [404, 410], true)) {
            return 'gone';
        }
        // Sem o corpo nem o endereço: eles identificam o navegador da pessoa.
        Log::warning('Push do navegador recusado (HTTP '.$res->status().').');

        return 'failed';
    }

    /** @return bool chaves do navegador no formato certo */
    public static function validKeys(string $p256dh, string $auth): bool
    {
        $point = self::raw($p256dh);

        return strlen($point) === 65 && $point[0] === "\x04" && strlen(self::raw($auth)) === 16 && openssl_pkey_get_public(self::pem($point)) !== false;
    }

    /**
     * RFC 8291 (aes128gcm). `$salt` e `$localPem` só são informados no teste, com os valores do exemplo da norma.
     */
    public static function encrypt(string $text, string $browserKey, string $auth, ?string $salt = null, ?string $localPem = null): string
    {
        $salt ??= random_bytes(16);
        $localPem ??= self::newKey()[0];
        $local = openssl_pkey_get_private($localPem);
        $browser = openssl_pkey_get_public(self::pem($browserKey));
        $secret = $local !== false && $browser !== false ? openssl_pkey_derive($browser, $local, 32) : false;
        if ($local === false || $secret === false) {
            throw new RuntimeException('Chave do push do navegador inválida.');
        }
        $public = self::point($local);
        $ikm = hash_hkdf('sha256', str_pad($secret, 32, "\0", STR_PAD_LEFT), 32, "WebPush: info\0".$browserKey.$public, $auth);
        $key = hash_hkdf('sha256', $ikm, 16, "Content-Encoding: aes128gcm\0", $salt);
        $nonce = hash_hkdf('sha256', $ikm, 12, "Content-Encoding: nonce\0", $salt);
        // Um registro só, terminado em 0x02.
        $cipher = openssl_encrypt($text."\x02", 'aes-128-gcm', $key, OPENSSL_RAW_DATA, $nonce, $tag);
        if ($cipher === false) {
            throw new RuntimeException('Falha ao cifrar o push do navegador.');
        }

        return $salt.pack('N', 4096).chr(strlen($public)).$public.$cipher.$tag;
    }

    private static function token(string $host, #[\SensitiveParameter] string $pem): string
    {
        $input = self::b64((string) json_encode(['typ' => 'JWT', 'alg' => 'ES256'])).'.'.self::b64((string) json_encode([
            'aud' => 'https://'.$host, 'exp' => time() + 6 * 3600, 'sub' => rtrim((string) config('orvya.app_url'), '/'),
        ], JSON_UNESCAPED_SLASHES));
        if (! openssl_sign($input, $der, $pem, OPENSSL_ALGO_SHA256)) {
            throw new RuntimeException('Falha ao assinar o push do navegador.');
        }

        return $input.'.'.self::b64(ApnsClient::derToRaw($der));
    }

    /** @return array{string, string} chave privada em PEM e o ponto público, com 65 bytes */
    private static function newKey(): array
    {
        $key = openssl_pkey_new(['curve_name' => 'prime256v1', 'private_key_type' => OPENSSL_KEYTYPE_EC]);
        if ($key === false || ! openssl_pkey_export($key, $pem)) {
            throw new RuntimeException('Falha ao criar a chave do push do navegador.');
        }

        return [$pem, self::point($key)];
    }

    private static function point(\OpenSSLAsymmetricKey $key): string
    {
        $ec = (array) (openssl_pkey_get_details($key)['ec'] ?? []);

        return "\x04".str_pad((string) ($ec['x'] ?? ''), 32, "\0", STR_PAD_LEFT).str_pad((string) ($ec['y'] ?? ''), 32, "\0", STR_PAD_LEFT);
    }

    private static function pem(string $point): string
    {
        return "-----BEGIN PUBLIC KEY-----\n".chunk_split(base64_encode(hex2bin(self::SPKI).$point), 64, "\n").'-----END PUBLIC KEY-----';
    }

    private static function b64(string $data): string
    {
        return rtrim(strtr(base64_encode($data), '+/', '-_'), '=');
    }

    private static function raw(string $b64): string
    {
        return (string) base64_decode(strtr($b64, '-_', '+/'), true);
    }
}
