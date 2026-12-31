<?php

namespace App\Modules\Drive;

use App\Core\Errors\AppError;
use App\Core\Errors\Errors;
use Illuminate\Http\Client\PendingRequest;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * API de um serviço de arquivos (Google Drive ou OneDrive) em nome da pessoa. As mensagens são para a tela; o corpo do erro do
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

    /** O arquivo ou a pasta, se ainda existe. @return array{id: string, name: string, url: string, folder: bool} */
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
     */
    protected function send(callable $send, int $timeout = 20, bool $redirect = false): Response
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
        if ($r->successful() || ($redirect && $r->redirect())) {
            return $r;
        }
        if ($r->status() === 401 && $this->refused !== null) {
            ($this->refused)();
        }
        $reason = static::reason($r);
        Log::info('['.static::NAME.'] Pedido recusado', ['status' => $r->status(), 'motivo' => $reason]);

        throw static::refusal($r, $reason) ?? match ($r->status()) {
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
}
