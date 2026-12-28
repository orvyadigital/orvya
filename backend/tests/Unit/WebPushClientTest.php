<?php

namespace Tests\Unit;

use App\Modules\Alerts\WebPushClient;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

/** Push do navegador: a cifra bate com o exemplo da norma e só os servidores dos navegadores são aceitos. */
class WebPushClientTest extends TestCase
{
    private static function raw(string $b64): string
    {
        return (string) base64_decode(strtr($b64, '-_', '+/'));
    }

    /** RFC 8291, apêndice A. */
    public function test_cifra_como_o_exemplo_da_norma(): void
    {
        $point = self::raw('BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8');
        $key = openssl_pkey_new(['ec' => ['curve_name' => 'prime256v1', 'x' => substr($point, 1, 32), 'y' => substr($point, 33), 'd' => self::raw('yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw')]]);
        $this->assertNotFalse($key);
        openssl_pkey_export($key, $pem);

        $body = WebPushClient::encrypt(
            'When I grow up, I want to be a watermelon',
            self::raw('BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4'),
            self::raw('BTBZMqHH6r4Tts7J_aSIgg'), self::raw('DGv6ra1nlYgDCS1FRnbzlw'), $pem,
        );

        $this->assertSame(
            'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN',
            rtrim(strtr(base64_encode($body), '+/', '-_'), '='),
        );
    }

    #[DataProvider('enderecos')]
    public function test_so_chama_os_servidores_dos_navegadores(string $endpoint, bool $allowed): void
    {
        $this->assertSame($allowed, WebPushClient::allowed($endpoint));
    }

    public static function enderecos(): array
    {
        return [
            ['https://fcm.googleapis.com/fcm/send/abc', true],
            ['https://updates.push.services.mozilla.com/wpush/v2/abc', true],
            ['https://web.push.apple.com/abc', true],
            ['https://wns2-by3p.notify.windows.com/w/?token=abc', true],
            ['http://fcm.googleapis.com/fcm/send/abc', false],
            ['https://fcm.googleapis.com.exemplo.com/abc', false],
            ['https://fcm.googleapis.com@127.0.0.1/abc', false],
            ['https://fcm.googleapis.com:8443/abc', false],
            ['https://127.0.0.1/abc', false],
        ];
    }

    public function test_confere_as_chaves_do_navegador(): void
    {
        $key = 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4';
        $this->assertTrue(WebPushClient::validKeys($key, 'BTBZMqHH6r4Tts7J_aSIgg'));
        $this->assertFalse(WebPushClient::validKeys($key, 'BTBZ'));
        $this->assertFalse(WebPushClient::validKeys('AAAA', 'BTBZMqHH6r4Tts7J_aSIgg'));
    }
}
