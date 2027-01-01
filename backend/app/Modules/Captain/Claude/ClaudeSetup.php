<?php

namespace App\Modules\Captain\Claude;

use App\Core\Errors\AppError;
use App\Core\Errors\Errors;
use App\Modules\Captain\Office\OfficeLlmCli;
use Illuminate\Support\Facades\Cache;

/**
 * O `claude setup-token` conduzido pelo servidor. O Claude Code CLI roda num terminal falso (`script`), com uma pasta
 * temporária de HOME, e a conversa com ele segue entre as requisições: {@see start()} devolve a página do Claude onde o
 * administrador autoriza; quando ele cola o código que a página mostra, {@see submit()} o manda ao terminal, e o token
 * aparece na saída. Tudo fica em `sys_get_temp_dir()` e some em {@see cancel()}, ao terminar; abandonado, o
 * processo encerra sozinho em {@see TTL} segundos.
 *
 * Cada escritório tem no máximo uma conexão em andamento: começar outra substitui a anterior.
 */
class ClaudeSetup
{
    /** Segundos de uma tentativa: a janela do Claude e o processo vivem até aqui. */
    public const TTL = 900;

    private const KEY = 'captain:claude-setup:';

    /** Página de autorização do Claude, como o CLI a mostra. */
    private const URL = '{https://claude\.(?:ai|com)/[A-Za-z0-9/_.\-]*oauth/authorize\?[A-Za-z0-9\-._~%&=+:/?]+}';

    /** Token de longa duração que o CLI imprime no fim (`sk-ant-oat01-…`). */
    private const TOKEN = '~sk-ant-oat01-[A-Za-z0-9_\-]+~';

    /** @return string endereço da página do Claude onde a conexão é autorizada */
    public function start(string $tenant): string
    {
        $this->cancel($tenant);
        // Tentativas abandonadas: o processo já encerrou sozinho, falta a pasta.
        foreach (glob(sys_get_temp_dir().'/orvya-claude-*', GLOB_ONLYDIR) ?: [] as $old) {
            if ((int) @filemtime($old) < time() - 2 * self::TTL) {
                self::remove($old);
            }
        }
        $dir = sys_get_temp_dir().'/orvya-claude-'.bin2hex(random_bytes(12));
        if (! mkdir($dir.'/home', 0700, true) || ! posix_mkfifo($dir.'/in', 0600)) {
            throw Errors::upstream('Não foi possível abrir a conexão com o Claude agora. Tente de novo.');
        }
        touch($dir.'/out');
        // Terminal largo: o token e o endereço saem em uma linha só, sem quebra no meio.
        file_put_contents($dir.'/run.sh', "stty cols 1000 rows 60 2>/dev/null\nexec ".escapeshellarg(OfficeLlmCli::bin())." setup-token\n");

        $env = 'env -i HOME='.escapeshellarg($dir.'/home').' PATH='.escapeshellarg((string) getenv('PATH') ?: '/usr/local/bin:/usr/bin:/bin')
            .' TERM=xterm-256color LANG=C.UTF-8 ';
        $term = 'exec timeout '.self::TTL.' script -qfec '.escapeshellarg('sh '.escapeshellarg($dir.'/run.sh')).' /dev/null'
            .' <'.escapeshellarg($dir.'/in').' >>'.escapeshellarg($dir.'/out').' 2>&1';
        // Segura a ponta de escrita da entrada: sem ela, o terminal lê o fim do arquivo e o CLI encerra.
        $keep = 'exec sleep '.self::TTL.' >'.escapeshellarg($dir.'/in');
        $cmd = $env.'setsid sh -c '.escapeshellarg($term).' </dev/null >/dev/null 2>&1 & '
            .$env.'setsid sh -c '.escapeshellarg($keep).' </dev/null >/dev/null 2>&1 &';
        shell_exec($cmd);
        Cache::put(self::KEY.$tenant, $dir, self::TTL);

        $deadline = microtime(true) + 25;
        do {
            $url = self::url(self::read($dir));
            if ($url !== null) {
                return $url;
            }
            usleep(250_000);
        } while (microtime(true) < $deadline);
        self::close($tenant, $dir);

        throw Errors::upstream('Não foi possível abrir a conexão com o Claude agora. Tente de novo.');
    }

    /** Manda o código colado pela pessoa ao terminal e devolve o token que o CLI emitir. */
    public function submit(string $tenant, string $code): string
    {
        $dir = Cache::get(self::KEY.$tenant);
        $in = is_string($dir) ? @fopen($dir.'/in', 'r+') : false;
        if ($in === false) {
            throw self::expired();
        }
        // O Enter vai depois, sozinho: junto do código, o CLI o lê como parte do texto colado e não envia nada.
        fwrite($in, $code);
        fflush($in);
        usleep(1_000_000);
        fwrite($in, "\r");
        fclose($in);

        $sent = microtime(true);
        do {
            usleep(300_000);
            $screen = self::screen(self::read($dir));
            if (preg_match(self::TOKEN, $screen) === 1) {
                // Mais uma leitura: a primeira pode ter pegado o token ainda sendo escrito.
                usleep(500_000);
                preg_match(self::TOKEN, self::screen(self::read($dir)), $m);
                self::close($tenant, $dir);

                return $m[0] ?? throw Errors::upstream('Não foi possível concluir a conexão com o Claude. Comece de novo.');
            }
            if (str_contains($screen, 'OAuth error')) {
                break;
            }
            // Código pela metade: o CLI continua esperando, e a pessoa pode colar de novo. O aviso de uma tentativa
            // anterior sai da tela assim que ele aceita o código, por isso a espera.
            if (microtime(true) - $sent > 3 && str_contains($screen, 'look like the full code')) {
                throw Errors::rule('CLAUDE_CODIGO_INCOMPLETO', 'Este código está incompleto. Copie tudo, inclusive o # do meio.');
            }
        } while (microtime(true) - $sent < 30);
        self::close($tenant, $dir);

        throw Errors::rule('CLAUDE_CODIGO_RECUSADO', 'O Claude não aceitou o código. Comece de novo.');
    }

    /** Encerra a tentativa do escritório: o terminal, o processo e a pasta com o que ele escreveu. */
    public function cancel(string $tenant): void
    {
        $dir = Cache::get(self::KEY.$tenant);
        if (is_string($dir)) {
            self::close($tenant, $dir);
        }
    }

    /** Encerra esta tentativa. Outra, que já a tenha substituído, continua. */
    private static function close(string $tenant, string $dir): void
    {
        if (Cache::get(self::KEY.$tenant) === $dir) {
            Cache::forget(self::KEY.$tenant);
        }
        self::kill($dir);
        self::remove($dir);
    }

    /** O que o terminal escreveu até agora. Sem a pasta, a tentativa foi cancelada ou substituída durante a espera. */
    private static function read(string $dir): string
    {
        $out = @file_get_contents($dir.'/out');

        return $out !== false ? $out : throw self::expired();
    }

    private static function expired(): AppError
    {
        return Errors::rule('CLAUDE_SESSAO_EXPIRADA', 'A conexão com o Claude venceu ou foi interrompida. Comece de novo.');
    }

    /**
     * Os processos da tentativa (o terminal, o CLI e o que ele abriu), achados pela pasta de HOME, que só eles têm.
     * Guardar os números não serve: depois de um reinício do contêiner, eles são de outros processos.
     */
    private static function kill(string $dir): void
    {
        foreach (glob('/proc/[0-9]*', GLOB_ONLYDIR) ?: [] as $proc) {
            if (str_starts_with((string) @file_get_contents($proc.'/environ'), 'HOME='.$dir."/home\0")) {
                @posix_kill((int) basename($proc), 15);
            }
        }
    }

    private static function remove(string $path): void
    {
        if (is_dir($path) && ! is_link($path)) {
            foreach (scandir($path) ?: [] as $entry) {
                if ($entry !== '.' && $entry !== '..') {
                    self::remove($path.'/'.$entry);
                }
            }
            @rmdir($path);

            return;
        }
        @unlink($path);
    }

    private static function url(string $out): ?string
    {
        return preg_match(self::URL, self::screen($out), $m) === 1 ? $m[0] : null;
    }

    /**
     * O texto que a pessoa veria no terminal. O CLI não escreve espaços nem repete o que já está na tela: move o cursor e
     * redesenha só o que mudou. Tirar os códigos de controle, sem segui-los, juntaria palavras e perderia letras do token.
     */
    public static function screen(string $raw): string
    {
        /** @var array<int, array<int, string>> $rows linha => coluna => caractere */
        $rows = [];
        $erased = [];
        $x = $y = 0;
        $erase = static function (int $row, int $from, int $to) use (&$rows, &$erased): void {
            $line = self::line($rows[$row] ?? []);
            if ($line !== '') {
                $erased[] = $line;
            }
            $rows[$row] = array_filter($rows[$row] ?? [], static fn (int $col) => $col < $from || $col > $to, ARRAY_FILTER_USE_KEY);
        };
        // Título e link (OSC), movimento e cor (CSI), outros escapes, controles e texto.
        preg_match_all('/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\\\)|\x1b\[([0-9;?<>=]*)[ -\/]*([@-~])|\x1b[ -\/]*[0-~]|[\x00-\x1f]|[^\x00-\x1f]+/u', mb_scrub($raw), $parts, PREG_SET_ORDER);
        foreach ($parts as $part) {
            $n = max(1, (int) ($part[1] ?? 0));
            if (isset($part[2])) {
                match ($part[2]) {
                    'A' => $y = max(0, $y - $n),
                    'B' => $y += $n,
                    'C' => $x += $n,
                    'D' => $x = max(0, $x - $n),
                    'G' => $x = $n - 1,
                    'H' => [$y, $x] = [$n - 1, max(1, (int) (explode(';', $part[1])[1] ?? 1)) - 1],
                    'K' => $erase($y, $part[1] === '1' || $part[1] === '2' ? 0 : $x, $part[1] === '1' ? $x : PHP_INT_MAX),
                    'J' => array_map(static fn (int $row) => $erase($row, $row === $y && (int) $part[1] === 0 ? $x : 0, PHP_INT_MAX),
                        array_filter(array_keys($rows), static fn (int $row) => (int) $part[1] !== 0 || $row >= $y)),
                    default => null,
                };
            } elseif ($part[0] === "\r") {
                $x = 0;
            } elseif ($part[0] === "\n") {
                $y++;
            } elseif ($part[0] === "\x08") {
                $x = max(0, $x - 1);
            } elseif ($part[0][0] >= ' ') {
                foreach (mb_str_split($part[0]) as $char) {
                    $rows[$y][$x++] = $char;
                }
            }
        }
        ksort($rows);

        // Se o CLI limpar a tela ao terminar, o token só existe no que ele apagou.
        return implode("\n", array_map(self::line(...), $rows)).(preg_match(self::TOKEN, implode("\n", $erased), $m) === 1 ? "\n".$m[0] : '');
    }

    /** @param array<int, string> $cells coluna => caractere */
    private static function line(array $cells): string
    {
        $line = '';
        for ($i = 0, $end = $cells === [] ? 0 : max(array_keys($cells)) + 1; $i < $end; $i++) {
            $line .= $cells[$i] ?? ' ';
        }

        return rtrim($line);
    }
}
