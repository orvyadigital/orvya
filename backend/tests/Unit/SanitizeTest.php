<?php

namespace Tests\Unit;

use App\Core\Support\Sanitize;
use PHPUnit\Framework\TestCase;

/** O que o texto formatado guarda ao salvar; o engine repete a lista em services/engine/src/core/sanitize.ts. */
class SanitizeTest extends TestCase
{
    public function test_a_lista_numerada_guarda_o_numero_em_que_comeca(): void
    {
        $html = '<ol start="2"><li><p>Segundo</p></li></ol>';
        $this->assertSame($html, Sanitize::cleanHtml($html));
        foreach (['-1', '2x', '1.5', '', "2\n", '1234567890', '2&quot; onclick=&quot;x'] as $start) {
            $this->assertSame('<ol><li>a</li></ol>', Sanitize::cleanHtml("<ol start=\"$start\" type=\"a\" class=\"x\"><li>a</li></ol>"), $start);
        }
        $this->assertSame('<ul><li>a</li></ul>', Sanitize::cleanHtml('<ul start="2"><li start="2">a</li></ul>'));
    }

    public function test_o_link_guarda_so_os_enderecos_permitidos(): void
    {
        foreach (['https://exemplo.com.br', 'mailto:a@exemplo.com.br', 'tel:+5541999990000'] as $href) {
            $this->assertSame("<a href=\"$href\" target=\"_blank\" rel=\"noopener noreferrer\">a</a>", Sanitize::cleanHtml("<a href=\"$href\">a</a>"));
        }
        foreach (['javascript:alert(1)', 'data:text/html,x', 'sms:+5541999990000', 'tel'."\n".'x:1'] as $href) {
            $this->assertSame('<a target="_blank" rel="noopener noreferrer">a</a>', Sanitize::cleanHtml("<a href=\"$href\">a</a>"), $href);
        }
    }
}
