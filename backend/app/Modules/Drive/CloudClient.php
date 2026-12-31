<?php

namespace App\Modules\Drive;

use App\Core\Errors\AppError;
use App\Core\Errors\Errors;
use Illuminate\Http\Client\PendingRequest;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Symfony\Component\Mime\MimeTypes;
use Throwable;

/**
 * API de um serviço de arquivos (Google Drive, OneDrive, Dropbox ou Box) em nome da pessoa. As mensagens são para a tela; o corpo do erro do
 * serviço nunca sai daqui. Um item é sempre `['id', 'name', 'url', 'folder']`.
 */
abstract class CloudClient
{
    /** Nome do serviço na tela. */
    protected const NAME = '';

    /** Grupo em `config/orvya.php`. */
    protected const CONFIG = '';

    /**
     * @param  \Closure(?string): string  $token  devolve um token de acesso válido; com o que foi recusado, um novo
     * @param  (\Closure(): void)|null  $refused  o serviço recusou também o token novo: a conta precisa ser conectada de novo
     */
    public function __construct(private \Closure $token, private ?\Closure $refused = null) {}

    /**
     * Uma página de uma pasta (sem ela, o início do armazenamento) ou da pesquisa. O que o serviço pede para a página seguinte
     * vai cifrado à tela e volta.
     *
     * @return array{items: list<array{id: string, name: string, url: string, folder: bool, size: int, mimeType: string}>, next: ?string}
     */
    abstract public function browse(?string $folderId, string $search = '', ?string $next = null): array;

    /**
     * O arquivo ou a pasta, se ainda existe. `writable`, quando o serviço diz se a pessoa pode gravar ali.
     *
     * @return array{id: string, name: string, url: string, folder: bool, writable?: bool}
     */
    abstract public function item(string $id): array;

    /** Pasta nova no início do armazenamento da pessoa. @return array{id: string, name: string, url: string, folder: bool} */
    abstract public function createFolder(string $name): array;

    /** @return array{id: string, name: string, url: string, folder: bool} o arquivo criado, na pasta ou no início */
    abstract public function upload(string $name, string $mime, string $bytes, ?string $folderId): array;

    /** Código do motivo da recusa, na resposta do serviço. */
    abstract protected static function reason(Response $r): string;

    /** O erro próprio do serviço para o motivo; null: o comum. */
    abstract protected static function refusal(Response $r, string $reason): ?AppError;

    protected static function url(string $path): string
    {
        return rtrim((string) config('orvya.'.static::CONFIG.'.api_url'), '/').$path;
    }

    /**
     * @param  callable(PendingRequest): Response  $send
     * @param  bool  $redirect  a resposta certa é um redirecionamento, que quem chamou segue sem o token
     * @param  list<int>  $accept  situações de erro que quem chamou trata
     */
    protected function send(callable $send, int $timeout = 20, bool $redirect = false, array $accept = []): Response
    {
        $token = null;
        for ($try = 0; $try < 2; $try++) {
            try {
                $token = ($this->token)($token);
                $r = $send(Http::withToken($token)->acceptJson()->timeout($timeout)->withOptions(['allow_redirects' => false]));
            } catch (AppError $e) {
                throw $e;
            } catch (Throwable) {
                throw self::unreachable();
            }
            if ($r->status() !== 401) {
                break;
            }
        }
        if ($r->successful() || ($redirect && $r->redirect()) || in_array($r->status(), $accept, true)) {
            return $r;
        }
        if ($r->status() === 401 && $this->refused !== null) {
            ($this->refused)();
        }

        throw self::failure($r);
    }

    /** O erro da recusa, já com a mensagem para a tela. */
    protected static function failure(Response $r): AppError
    {
        $reason = static::reason($r);
        Log::info('['.static::NAME.'] Pedido recusado', ['status' => $r->status(), 'motivo' => $reason]);

        return static::refusal($r, $reason) ?? match ($r->status()) {
            401 => Errors::rule('DRIVE_RECONNECT', 'Conecte o '.static::NAME.' de novo para continuar.'),
            403 => Errors::forbidden('O '.static::NAME.' não permitiu esta ação na sua conta.', 'DRIVE_FORBIDDEN'),
            429 => self::busy(),
            default => Errors::upstream('O '.static::NAME.' não respondeu como esperado. Tente de novo em instantes.'),
        };
    }

    protected static function unreachable(): AppError
    {
        return Errors::upstream('Não foi possível falar com o '.static::NAME.'. Tente de novo em instantes.');
    }

    protected static function busy(): AppError
    {
        return Errors::rateLimited('O '.static::NAME.' está com pedidos demais agora. Tente de novo em instantes.');
    }

    protected static function full(): AppError
    {
        return Errors::rule('DRIVE_FULL', 'Seu '.static::NAME.' está sem espaço.');
    }

    protected static function notFound(string $message): AppError
    {
        return Errors::notFound($message, 'DRIVE_NOT_FOUND');
    }

    protected static function preparing(): AppError
    {
        return Errors::rule('DRIVE_CONVERTING', 'O '.static::NAME.' ainda está preparando este arquivo. Tente de novo em instantes.');
    }

    protected static function changed(): AppError
    {
        return Errors::field('next', 'A lista mudou. Abra a pasta de novo.');
    }

    /** O arquivo cabe num envio só, que é como o Orvya manda? */
    protected static function fitsUpload(string $bytes, int $mb): void
    {
        if (strlen($bytes) > $mb * 1024 * 1024) {
            throw Errors::rule('DRIVE_TOO_LARGE', "O arquivo passa de $mb MB, o limite do ".static::NAME.' para receber de uma vez. Baixe-o e envie pelo '.static::NAME.'.');
        }
    }

    /** O tipo pela extensão, para os serviços que não o dizem. */
    protected static function mimeOf(string $name): string
    {
        return MimeTypes::getDefault()->getMimeTypes(mb_strtolower(pathinfo($name, PATHINFO_EXTENSION)))[0] ?? 'application/octet-stream';
    }

    /** Baixa de um endereço já autorizado pelo serviço, em outro servidor dele: sem o token, e só por HTTPS. */
    protected static function fetch(mixed $url): ?string
    {
        $scheme = is_string($url) ? parse_url($url, PHP_URL_SCHEME) : null;
        if ($scheme === null || ($scheme !== 'https' && ! str_starts_with($url, self::url('/')))) {
            return null;
        }
        try {
            $r = Http::timeout(90)->withOptions(['allow_redirects' => false])->get($url);
        } catch (Throwable) {
            throw self::unreachable();
        }

        return match (true) {
            $r->successful() => $r->body(),
            $r->serverError(), $r->status() === 429 => throw self::busy(),
            default => null,
        };
    }

    /** A extensão com o ponto, ou vazio. */
    protected static function extension(string $name): string
    {
        return preg_match('/\.[A-Za-z0-9]{1,5}$/D', $name, $m) ? $m[0] : '';
    }

    /** Os serviços recusam alguns caracteres e os nomes que o Windows reserva. */
    protected static function cleanName(string $name): string
    {
        $ext = self::extension($name);
        $base = (string) preg_replace('~["*:<>?/\\\\|\x00-\x1F\x7F]+~', '-', substr($name, 0, strlen($name) - strlen($ext)));
        $base = trim(mb_substr((string) preg_replace('/^[~$\s.]+/', '', $base), 0, 180), " .\t");

        return ($base === '' || preg_match('/^(con|prn|aux|nul|com\d|lpt\d|desktop)$/iD', $base) ? trim("Documento $base") : $base).$ext;
    }
}
