<?php

namespace Tests\Unit;

use Illuminate\Filesystem\Filesystem;
use PHPUnit\Framework\TestCase;
use Symfony\Component\Process\Process;

/**
 * `scripts/orvya.sh` numa pasta à parte, com um `docker` de mentira que só anota: o que apaga os volumes nunca roda em
 * produção e, fora dela, só com o nome do projeto digitado. Precisa do repositório inteiro (contêiner de verificações e CI);
 * só com `backend/`, é pulado.
 */
class OrvyaShTest extends TestCase
{
    private string $dir = '';

    protected function setUp(): void
    {
        parent::setUp();
        $root = dirname(__DIR__, 3);
        if (! is_file("$root/scripts/orvya.sh")) {
            $this->markTestSkipped('Sem a raiz do repositório nesta cópia.');
        }
        $this->dir = sys_get_temp_dir().'/orvya-sh-'.bin2hex(random_bytes(6));
        mkdir("$this->dir/scripts", 0700, true);
        copy("$root/scripts/orvya.sh", "$this->dir/scripts/orvya.sh");
        copy("$root/docker-compose.yml", "$this->dir/docker-compose.yml");
    }

    protected function tearDown(): void
    {
        if ($this->dir !== '') {
            (new Filesystem)->deleteDirectory($this->dir);
        }
        parent::tearDown();
    }

    /** @return array{int|null, string} código de saída e o que chegou ao docker */
    private function orvya(string $args, string $env, string $typed = ''): array
    {
        file_put_contents("$this->dir/.env", $env);
        (new Filesystem)->delete("$this->dir/docker.log");
        $process = new Process(
            ['bash', '-c', 'docker() { echo "$*" >> docker.log; }; export -f docker; bash scripts/orvya.sh '.$args],
            $this->dir,
            ['APP_ENV' => false, 'COMPOSE_PROJECT_NAME' => false],
            $typed,
        );
        $process->run();

        return [$process->getExitCode(), (string) @file_get_contents("$this->dir/docker.log")];
    }

    public function test_em_producao_nada_apaga_os_volumes(): void
    {
        foreach (["APP_ENV=production\n", "APP_ENV=\"production\"\r\n", "APP_ENV=production # no ar\n"] as $env) {
            foreach (['reset', 'down -v', 'down -t 5 -v', 'down --volumes'] as $args) {
                $this->assertSame([1, ''], $this->orvya($args, $env, "orvya-php\n"), $args);
            }
        }
        $this->assertSame([0, "compose down\n"], $this->orvya('down', "APP_ENV=production\n"));
    }

    public function test_fora_de_producao_so_apaga_com_o_nome_do_projeto(): void
    {
        $wiped = [0, "compose down -v\ncompose up -d --build\n"];
        foreach (['', "\n", "sim\n"] as $typed) {
            $this->assertSame([1, ''], $this->orvya('reset', "APP_ENV=local\n", $typed));
        }
        $this->assertSame($wiped, $this->orvya('reset', "APP_ENV=local\n", "orvya-php\n"));

        $other = "APP_ENV=local\nCOMPOSE_PROJECT_NAME=outro\n";
        $this->assertSame([1, ''], $this->orvya('reset', $other, "orvya-php\n"));
        $this->assertSame($wiped, $this->orvya('reset', $other, "outro\n"));
        $this->assertSame([1, ''], $this->orvya('down --volumes', $other));
        $this->assertSame([0, "compose down --volumes\n"], $this->orvya('down --volumes', $other, "outro\n"));
        // Parar sem apagar continua sem pergunta.
        $this->assertSame([0, "compose down --remove-orphans\n"], $this->orvya('down --remove-orphans', $other));
    }
}
