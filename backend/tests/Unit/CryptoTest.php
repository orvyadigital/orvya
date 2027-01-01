<?php

namespace Tests\Unit;

use App\Core\Support\Crypto;
use RuntimeException;
use Tests\TestCase;

class CryptoTest extends TestCase
{
    /** Com a tag encurtada, o conteúdo trocado passaria por tentativa: só vale a inteira. */
    public function test_segredo_com_a_tag_encurtada_e_recusado(): void
    {
        $segredo = Crypto::encrypt('conteúdo');
        $this->assertSame('conteúdo', Crypto::decrypt($segredo));

        $partes = explode(':', $segredo);
        $partes[2] = base64_encode(substr((string) base64_decode($partes[2]), 0, 4));
        $this->expectException(RuntimeException::class);
        Crypto::decrypt(implode(':', $partes));
    }
}
