<?php

namespace App\Core\Services;

use Aws\Exception\AwsException;
use Aws\S3\Exception\S3Exception;
use Aws\S3\S3Client;
use Closure;
use Generator;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use Psr\Http\Message\StreamInterface;
use Throwable;

/**
 * Armazenamento S3: MinIO do `.env` por padrão, ou a conexão salva em Super Admin › Integrações.
 * Chaves sempre prefixadas por tenants/{tenantId}/…; downloads são servidos pela API após checar permissão.
 */
class StorageService
{
    public const STORAGE_SETTING_KEY = 'storage.s3';

    /** Conexão substituída na troca de bucket, guardada até os arquivos dela serem copiados. */
    public const STORAGE_PREVIOUS_KEY = 'storage.s3.previous';

    /** O S3 aceita até 10.000 partes por envio: com 16 MB, um arquivo de até 160 GB. */
    private const UPLOAD_PART = 16 * 1024 * 1024;

    private const READ_RANGE = 8 * 1024 * 1024;

    /** @var array{client: S3Client, bucket: string, source: string}|null */
    private ?array $localTarget = null;

    /** Conexões abertas, pela configuração salva. @var array<string, array{client: S3Client, bucket: string, source: string}> */
    private array $connections = [];

    /** Origem da cópia que não respondeu: até quando as exclusões não passam por ela. @var array<string, float> */
    private array $unreachable = [];

    public function __construct(private SettingsService $settings) {}

    /** @param array{endpoint: ?string, region: string, accessKeyId: string, secretAccessKey: string, forcePathStyle: bool} $s */
    public static function clientFor(array $s): S3Client
    {
        return new S3Client(array_filter([
            'version' => 'latest',
            'region' => $s['region'],
            'endpoint' => $s['endpoint'] ?: null,
            'use_path_style_endpoint' => $s['forcePathStyle'],
            'credentials' => ['key' => $s['accessKeyId'], 'secret' => $s['secretAccessKey']],
            'http' => ['connect_timeout' => 5, 'timeout' => 120],
        ], static fn ($v) => $v !== null));
    }

    /** MinIO da instalação (variáveis S3_*). @return array{client: S3Client, bucket: string, source: string} */
    public function local(): array
    {
        return $this->localTarget ??= [
            'client' => self::clientFor(['endpoint' => config('orvya.s3.endpoint'), 'region' => config('orvya.s3.region'), 'accessKeyId' => config('orvya.s3.key'), 'secretAccessKey' => config('orvya.s3.secret'), 'forcePathStyle' => true]),
            'bucket' => (string) config('orvya.s3.bucket'),
            'source' => 'env',
        ];
    }

    /** Destino atual dos arquivos. @return array{client: S3Client, bucket: string, source: string} */
    public function target(): array
    {
        $s = $this->settings->get(self::STORAGE_SETTING_KEY);

        return is_array($s) && ! empty($s['bucket']) ? $this->saved($s) : $this->local();
    }

    /**
     * De onde a cópia pode trazer arquivos para o destino atual: o MinIO da instalação e o bucket anterior. O que é
     * excluído sai também daqui; senão, a cópia o traria de volta.
     *
     * @return list<array{client: S3Client, bucket: string, source: string}>
     */
    public function origins(): array
    {
        if ($this->target()['source'] !== 'settings') {
            return [];
        }
        $previous = $this->settings->get(self::STORAGE_PREVIOUS_KEY);

        return [$this->local(), ...(is_array($previous) && ! empty($previous['bucket']) ? [$this->saved($previous)] : [])];
    }

    /** Uma conexão salva: a atual ou a que ela substituiu. @return array{client: S3Client, bucket: string, source: string} */
    public function saved(array $s): array
    {
        return $this->connections[(string) json_encode($s)] ??= [
            'client' => self::clientFor([
                'endpoint' => $s['endpoint'] ?? null, 'region' => $s['region'], 'accessKeyId' => $s['accessKeyId'],
                'secretAccessKey' => $this->settings->dec($s['secretAccessKeyEnc']), 'forcePathStyle' => (bool) ($s['forcePathStyle'] ?? false),
            ]),
            'bucket' => $s['bucket'],
            'source' => 'settings',
        ];
    }

    public function ensureBucket(): void
    {
        $target = $this->target();
        if ($target['source'] === 'settings') {
            return;
        }
        try {
            $target['client']->headBucket(['Bucket' => $target['bucket']]);
        } catch (Throwable) {
            try {
                $target['client']->createBucket(['Bucket' => $target['bucket']]);
            } catch (Throwable $e) {
                Log::warning('S3 indisponível: '.$e->getMessage());
            }
        }
    }

    public function key(?string $tenantId, string $entity, string $fileName = ''): string
    {
        $position = strrpos($fileName, '.');
        $extension = $position === false ? '' : (preg_replace('/[^.\w]/', '', strtolower(substr($fileName, $position))) ?? '');

        return ($tenantId ? "tenants/$tenantId" : 'platform')."/$entity/".Str::uuid().$extension;
    }

    /** @return array{key: string, size: int} */
    public function put(string $key, string $body, string $contentType = 'application/octet-stream', ?array $to = null): array
    {
        $t = $to ?? $this->target();
        $t['client']->putObject(['Bucket' => $t['bucket'], 'Key' => $key, 'Body' => $body, 'ContentType' => $contentType]);

        return ['key' => $key, 'size' => strlen($body)];
    }

    /**
     * Envio em partes, para o arquivo que não cabe na memória: `$produce` escreve os bytes, na ordem, pela função que
     * recebe. Se algo falhar antes do fim, o envio é desfeito e nada fica gravado.
     *
     * @param  Closure(Closure(string): void): void  $produce
     * @return int tamanho do arquivo
     */
    public function upload(string $key, string $contentType, Closure $produce): int
    {
        $t = $this->target();
        $object = ['Bucket' => $t['bucket'], 'Key' => $key];
        // O algoritmo de conferência declarado aqui passa a ser exigido em cada parte e no fechamento.
        $upload = $object + ['UploadId' => $t['client']->createMultipartUpload($object + ['ContentType' => $contentType, 'ChecksumAlgorithm' => 'CRC32'])['UploadId']];
        $parts = [];
        $pending = '';
        $size = 0;
        $send = static function (string $body) use ($t, $upload, &$parts): void {
            $part = ['PartNumber' => count($parts) + 1, 'ChecksumCRC32' => base64_encode(hash('crc32b', $body, true))];
            $parts[] = $part + ['ETag' => $t['client']->uploadPart($upload + $part + ['Body' => $body])['ETag']];
        };
        try {
            $produce(static function (string $bytes) use ($send, &$pending, &$size): void {
                $pending .= $bytes;
                $size += strlen($bytes);
                while (strlen($pending) >= self::UPLOAD_PART) {
                    $send(substr($pending, 0, self::UPLOAD_PART));
                    $pending = substr($pending, self::UPLOAD_PART);
                }
            });
            if ($pending !== '' || $parts === []) {
                $send($pending);
            }
            $t['client']->completeMultipartUpload($upload + ['MultipartUpload' => ['Parts' => $parts]]);
        } catch (Throwable $e) {
            try {
                $t['client']->abortMultipartUpload($upload);
            } catch (Throwable) {
                Log::warning("Envio em partes não desfeito: $key.");
            }
            throw $e;
        }

        return $size;
    }

    /** Descarta as partes de um envio que morreu sem concluir nem desistir (processo encerrado no meio). */
    public function discardUploads(string $key): void
    {
        $t = $this->target();
        foreach ($t['client']->listMultipartUploads(['Bucket' => $t['bucket'], 'Prefix' => $key])['Uploads'] ?? [] as $u) {
            if ($u['Key'] === $key) {
                $t['client']->abortMultipartUpload(['Bucket' => $t['bucket'], 'Key' => $key, 'UploadId' => $u['UploadId']]);
            }
        }
    }

    /** @return array{body: StreamInterface, contentType: ?string, size: ?int} */
    public function get(string $key, ?array $from = null): array
    {
        $t = $from ?? $this->target();
        $r = $t['client']->getObject(['Bucket' => $t['bucket'], 'Key' => $key]);

        return ['body' => $r['Body'], 'contentType' => $r['ContentType'] ?? null, 'size' => isset($r['ContentLength']) ? (int) $r['ContentLength'] : null];
    }

    /** Como `get`, ou null quando o objeto não existe. @return array{body: StreamInterface, contentType: ?string, size: ?int}|null */
    public function find(string $key, ?array $from = null): ?array
    {
        try {
            return $this->get($key, $from);
        } catch (S3Exception $e) {
            if ($e->getStatusCode() === 404) {
                return null;
            }
            throw $e;
        }
    }

    public function getBuffer(string $key, ?array $from = null): string
    {
        return (string) $this->get($key, $from)['body'];
    }

    /**
     * O objeto em pedaços, um pedido para cada um: o arquivo grande não passa inteiro pela memória nem pelo disco daqui.
     *
     * @return Generator<int, string>
     */
    public function chunks(string $key, int $size): Generator
    {
        $t = $this->target();
        for ($from = 0; $from < $size; $from += self::READ_RANGE) {
            $to = min($from + self::READ_RANGE, $size) - 1;
            yield (string) $t['client']->getObject(['Bucket' => $t['bucket'], 'Key' => $key, 'Range' => "bytes=$from-$to"])['Body'];
        }
    }

    /** Tamanho do objeto, ou null quando ele não existe. */
    public function size(string $key, ?array $at = null): ?int
    {
        $t = $at ?? $this->target();
        try {
            return (int) ($t['client']->headObject(['Bucket' => $t['bucket'], 'Key' => $key])['ContentLength'] ?? 0);
        } catch (S3Exception $e) {
            if ($e->getStatusCode() === 404) {
                return null;
            }
            throw $e;
        }
    }

    /** Uma página da listagem por prefixo (até 1000 chaves). @return array{items: list<array{key: string, size: int}>, next: ?string} */
    public function list(string $prefix, ?string $token = null, ?array $at = null): array
    {
        $t = $at ?? $this->target();
        $r = $t['client']->listObjectsV2(array_filter(['Bucket' => $t['bucket'], 'Prefix' => $prefix, 'ContinuationToken' => $token]));
        $items = array_map(static fn ($o) => ['key' => $o['Key'], 'size' => (int) ($o['Size'] ?? 0)], $r['Contents'] ?? []);

        return ['items' => $items, 'next' => ! empty($r['IsTruncated']) ? ($r['NextContinuationToken'] ?? null) : null];
    }

    public function remove(string $key, ?array $at = null): void
    {
        // As origens vêm primeiro: depois de gravar um arquivo, a cópia confere lá se ele ainda existe.
        foreach ($at ? [] : $this->origins() as $origin) {
            $this->removeFromOrigin($key, $origin);
        }
        $t = $at ?? $this->target();
        $t['client']->deleteObject(['Bucket' => $t['bucket'], 'Key' => $key]);
    }

    /**
     * A origem pode já ter sido desligada: uma tentativa curta e, sem resposta, uma pausa, para ela não segurar cada
     * exclusão feita no destino atual.
     *
     * @param  array{client: S3Client, bucket: string, source: string}  $origin
     */
    private function removeFromOrigin(string $key, array $origin): void
    {
        $server = $origin['client']->getEndpoint().'/'.$origin['bucket'];
        if (($this->unreachable[$server] ?? 0) > microtime(true)) {
            return;
        }
        try {
            $origin['client']->deleteObject(['Bucket' => $origin['bucket'], 'Key' => $key, '@retries' => 0, '@http' => ['connect_timeout' => 2, 'timeout' => 10]]);
        } catch (Throwable $e) {
            if ($e instanceof AwsException && $e->isConnectionError()) {
                $this->unreachable[$server] = microtime(true) + 30;
            }
            Log::warning("Arquivo excluído continua no bucket {$origin['bucket']}: {$e->getMessage()}");
        }
    }

    public function ping(): bool
    {
        try {
            $t = $this->target();
            $t['client']->headBucket(['Bucket' => $t['bucket']]);

            return true;
        } catch (Throwable) {
            return false;
        }
    }
}
