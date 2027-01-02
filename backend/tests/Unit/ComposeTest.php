<?php

namespace Tests\Unit;

use PHPUnit\Framework\TestCase;

/**
 * O navegador dos tribunais abre páginas de fora com a sandbox do Chromium desligada, e quem o contém é o contêiner: uma
 * rede sem o banco, o Redis e o PHP, e nenhum privilégio. Na produção, o registro de cada serviço tem limite de tamanho.
 * Precisa do repositório inteiro (contêiner de verificações e CI); só com `backend/`, é pulado.
 */
class ComposeTest extends TestCase
{
    private static function root(): string
    {
        return dirname(__DIR__, 3);
    }

    protected function setUp(): void
    {
        parent::setUp();
        if (! is_file(self::root().'/docker-compose.yml')) {
            $this->markTestSkipped('Sem a raiz do repositório nesta cópia.');
        }
    }

    private static function read(string $path): string
    {
        return (string) file_get_contents(self::root().'/'.$path);
    }

    /** @return array<string, string> linhas de cada item de uma seção do docker-compose.yml */
    private static function section(string $name, string $next): array
    {
        $section = explode("\n$next:\n", explode("\n$name:\n", self::read('docker-compose.yml'), 2)[1], 2)[0];
        preg_match_all('/^  ([\w-]+):\n((?:(?:    .*)?\n)*)/m', $section."\n", $m);

        return array_combine($m[1], $m[2]);
    }

    public function test_navegador_dos_tribunais_so_divide_a_rede_com_o_engine(): void
    {
        $services = self::section('services', 'networks');
        $this->assertSame(1, preg_match('/^    networks: \[([\w-]+)\]$/m', $services['court-browser'], $m), 'o navegador fica numa rede só');
        $network = $m[1];
        $this->assertStringContainsString("    networks: [internal, $network]\n", $services['engine']);

        // Todas as listas do arquivo, inclusive as dos blocos que outros serviços herdam: só as dos dois a citam.
        preg_match_all('/^ +networks: \[(.+)\]$/m', self::read('docker-compose.yml'), $lists);
        $this->assertCount(2, array_filter($lists[1], static fn (string $list): bool => in_array($network, explode(', ', $list), true)));
        foreach (glob(self::root().'/docker-compose.*.yml') ?: [] as $file) {
            $this->assertDoesNotMatchRegularExpression('/^  court-browser:\n(?:    .*\n)*    networks:/m', (string) file_get_contents($file), basename($file));
        }
    }

    public function test_rede_do_navegador_dos_tribunais_tem_a_mesma_saida_da_internal(): void
    {
        $networks = self::section('networks', 'volumes');
        foreach (['internal', 'tribunais'] as $name) {
            $this->assertStringContainsString("    enable_ipv6: true\n", $networks[$name]);
            $this->assertStringNotContainsString("    internal: true\n", $networks[$name]);
        }
    }

    public function test_navegador_dos_tribunais_roda_sem_privilegio(): void
    {
        $browser = self::section('services', 'networks')['court-browser'];
        foreach (['cap_drop: [ALL]', 'security_opt: ["no-new-privileges:true"]', 'read_only: true'] as $line) {
            $this->assertStringContainsString("    $line\n", $browser);
        }
    }

    public function test_na_producao_o_registro_de_cada_servico_tem_limite(): void
    {
        $production = self::read('docker-compose.production.yml');
        foreach (self::section('services', 'networks') as $name => $service) {
            if (! str_contains($service, "    profiles: [checks]\n")) {
                $this->assertMatchesRegularExpression("/^  $name:\n(?:    .*\n)*    logging: \*bounded-logging$/m", $production, $name);
            }
        }
    }
}
