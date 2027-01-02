<?php

namespace App\Modules\Superadmin;

use Closure;
use RuntimeException;

/**
 * ZIP (deflate) das exportações (superadmin.util.ts). Com `$sink`, cada entrada segue adiante assim que fica pronta: aqui
 * só ocupam espaço a entrada da vez e o índice. Sem ele, o ZIP fica em memória para `toBuffer()`. Acima de 4 GB ou de
 * 65.535 entradas, os campos comuns não bastam e entram os do ZIP64.
 */
final class ZipBuilder
{
    private const MAX_16 = 0xFFFF;

    private const MAX_32 = 0xFFFFFFFF;

    private const CHUNK = 1048576;

    private string $buffer = '';

    /** @var resource */
    private $directory;

    private int $entries = 0;

    private int $offset = 0;

    /** @param (Closure(string): void)|null $sink recebe os bytes do arquivo, na ordem */
    public function __construct(private ?Closure $sink = null)
    {
        $this->directory = self::temp();
    }

    /** @param string|iterable<string> $content inteiro ou em pedaços, lidos um de cada vez */
    public function add(string $name, string|iterable $content): void
    {
        // O cabeçalho leva o tamanho e o CRC: a entrada é comprimida antes, num arquivo temporário.
        $body = self::temp();
        $deflate = deflate_init(ZLIB_ENCODING_RAW);
        $hash = hash_init('crc32b');
        $size = 0;
        foreach (is_string($content) ? [$content] : $content as $piece) {
            hash_update($hash, $piece);
            $size += strlen($piece);
            self::write($body, deflate_add($deflate, $piece, ZLIB_NO_FLUSH));
        }
        self::write($body, deflate_add($deflate, '', ZLIB_FINISH));
        $crc = (int) hexdec(hash_final($hash));
        $packed = (int) ftell($body);
        self::write($this->directory, self::centralHeader($name, $crc, $packed, $size, $this->offset));
        $this->entries++;
        $this->emit(self::localHeader($name, $crc, $packed, $size));
        $this->copy($body);
    }

    /** Grava o índice e fecha o arquivo: depois daqui não entra mais nada. */
    public function finish(): void
    {
        $offset = $this->offset;
        $size = (int) ftell($this->directory);
        $this->copy($this->directory);
        $this->emit(self::endRecords($this->entries, $size, $offset));
    }

    public function toBuffer(): string
    {
        $this->finish();

        return $this->buffer;
    }

    public static function localHeader(string $name, int $crc, int $packed, int $size): string
    {
        $large = max($packed, $size) >= self::MAX_32;
        $extra = $large ? pack('vvPP', 1, 16, $size, $packed) : '';
        [$packed, $size] = $large ? [self::MAX_32, self::MAX_32] : [$packed, $size];

        return pack('VvvvVVVVvv', 0x04034B50, $large ? 45 : 20, 0x0800, 8, 0, $crc, $packed, $size, strlen($name), strlen($extra)).$name.$extra;
    }

    public static function centralHeader(string $name, int $crc, int $packed, int $size, int $offset): string
    {
        $large = max($packed, $size, $offset) >= self::MAX_32;
        $version = $large ? 45 : 20;
        $extra = $large ? pack('vvPPP', 1, 24, $size, $packed, $offset) : '';
        [$packed, $size, $offset] = $large ? [self::MAX_32, self::MAX_32, self::MAX_32] : [$packed, $size, $offset];

        return pack('VvvvvVVVVvvvvvVV', 0x02014B50, $version, $version, 0x0800, 8, 0, $crc, $packed, $size, strlen($name), strlen($extra), 0, 0, 0, 0, $offset).$name.$extra;
    }

    /** Fim do índice, com o registro e o localizador do ZIP64 quando a quantidade ou o tamanho passam dos campos comuns. */
    public static function endRecords(int $entries, int $size, int $offset): string
    {
        $zip64 = $entries >= self::MAX_16 || max($size, $offset) >= self::MAX_32
            ? pack('VPvvVVPPPP', 0x06064B50, 44, 45, 45, 0, 0, $entries, $entries, $size, $offset).pack('VVPV', 0x07064B50, 0, $offset + $size, 1)
            : '';
        $count = min($entries, self::MAX_16);

        return $zip64.pack('VvvvvVVv', 0x06054B50, 0, 0, $count, $count, min($size, self::MAX_32), min($offset, self::MAX_32), 0);
    }

    private function emit(string $bytes): void
    {
        $this->offset += strlen($bytes);
        if ($this->sink) {
            ($this->sink)($bytes);
        } else {
            $this->buffer .= $bytes;
        }
    }

    /** @param resource $from */
    private function copy($from): void
    {
        rewind($from);
        while (($bytes = (string) fread($from, self::CHUNK)) !== '') {
            $this->emit($bytes);
        }
        fclose($from);
    }

    /** Em memória até 8 MB e, acima disso, num arquivo que o PHP apaga ao fechar. @return resource */
    private static function temp()
    {
        return fopen('php://temp/maxmemory:8388608', 'w+b') ?: throw new RuntimeException('Não foi possível abrir o arquivo temporário do ZIP.');
    }

    /** @param resource $to */
    private static function write($to, string|false $bytes): void
    {
        if ($bytes === false || fwrite($to, $bytes) !== strlen($bytes)) {
            throw new RuntimeException('Faltou espaço para montar o ZIP.');
        }
    }
}
