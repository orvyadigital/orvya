<?php

namespace App\Modules\Drive;

use App\Core\Errors\AppError;
use App\Core\Errors\Errors;
use Illuminate\Http\Client\PendingRequest;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Throwable;

/** API do Google Drive (v3) em nome da pessoa. As mensagens são para a tela; o corpo do erro do Google nunca sai daqui. */
final class DriveClient
{
    public const FOLDER = 'application/vnd.google-apps.folder';

    private const FIELDS = 'id,name,mimeType,size,webViewLink,trashed,capabilities(canDownload)';

    /**
     * @param  \Closure(?string): string  $token  devolve um token de acesso válido; com o que foi recusado, um novo
     * @param  (\Closure(): void)|null  $refused  o Google recusou também o token novo: a conta precisa ser conectada de novo
     */
    public function __construct(private \Closure $token, private ?\Closure $refused = null) {}

    private static function url(string $path): string
    {
        return rtrim((string) config('orvya.google_drive.api_url'), '/').$path;
    }

    /** @param callable(PendingRequest): Response $send */
    private function send(callable $send, int $timeout = 20): Response
    {
        $token = null;
        for ($try = 0; $try < 2; $try++) {
            try {
                $token = ($this->token)($token);
                $r = $send(Http::withToken($token)->acceptJson()->timeout($timeout)->withOptions(['allow_redirects' => false]));
            } catch (AppError $e) {
                throw $e;
            } catch (Throwable) {
                throw Errors::upstream('Não foi possível falar com o Google Drive. Tente de novo em instantes.');
            }
            if ($r->status() !== 401) {
                break;
            }
        }
        if ($r->successful()) {
            return $r;
        }
        if ($r->status() === 401 && $this->refused !== null) {
            ($this->refused)();
        }
        $reason = (string) ($r->json('error.errors.0.reason') ?? '');
        Log::info('[Google Drive] Pedido recusado', ['status' => $r->status(), 'motivo' => $reason]);

        throw match (true) {
            $r->status() === 404 => Errors::notFound('O Orvya não tem acesso a este item do Google Drive. Escolha-o de novo na janela do Google Drive.', 'DRIVE_NOT_FOUND'),
            $reason === 'exportSizeLimitExceeded' => Errors::rule('DRIVE_EXPORT_TOO_LARGE', 'Este documento do Google é grande demais para ser convertido (o limite do Google é 10 MB). Baixe-o pelo Google Drive e envie o arquivo.'),
            $reason === 'storageQuotaExceeded' => Errors::rule('DRIVE_FULL', 'Seu Google Drive está sem espaço.'),
            in_array($reason, ['userRateLimitExceeded', 'rateLimitExceeded'], true) || $r->status() === 429 => Errors::rateLimited('O Google Drive está com pedidos demais agora. Tente de novo em instantes.'),
            $r->status() === 401 => Errors::rule('DRIVE_RECONNECT', 'Conecte o Google Drive de novo para continuar.'),
            $r->status() === 403 => Errors::forbidden('O Google Drive não permitiu esta ação na sua conta.', 'DRIVE_FORBIDDEN'),
            default => Errors::upstream('O Google Drive não respondeu como esperado. Tente de novo em instantes.'),
        };
    }

    /** @return array{email: string, name: ?string} a conta conectada */
    public function account(): array
    {
        $u = (array) $this->send(static fn ($h) => $h->get(self::url('/drive/v3/about'), ['fields' => 'user(displayName,emailAddress)']))->json('user');

        return ['email' => mb_substr((string) ($u['emailAddress'] ?? ''), 0, 320), 'name' => isset($u['displayName']) ? mb_substr((string) $u['displayName'], 0, 200) : null];
    }

    /** @return array<string, mixed> */
    public function file(string $id): array
    {
        $f = (array) $this->send(static fn ($h) => $h->get(self::url('/drive/v3/files/'.rawurlencode($id)), ['fields' => self::FIELDS, 'supportsAllDrives' => 'true']))->json();
        if (! empty($f['trashed'])) {
            throw Errors::notFound('Este item está na lixeira do Google Drive.', 'DRIVE_NOT_FOUND');
        }

        return $f;
    }

    public function download(string $id): string
    {
        return $this->send(static fn ($h) => $h->get(self::url('/drive/v3/files/'.rawurlencode($id)), ['alt' => 'media', 'supportsAllDrives' => 'true']), 90)->body();
    }

    public function export(string $id, string $mime): string
    {
        return $this->send(static fn ($h) => $h->get(self::url('/drive/v3/files/'.rawurlencode($id).'/export'), ['mimeType' => $mime]), 90)->body();
    }

    /** @return array<string, mixed> a pasta criada em Meu Drive */
    public function createFolder(string $name): array
    {
        return (array) $this->send(static fn ($h) => $h->post(self::url('/drive/v3/files?'.http_build_query(['fields' => self::FIELDS, 'supportsAllDrives' => 'true'])), ['name' => $name, 'mimeType' => self::FOLDER]))->json();
    }

    /** Envio em duas etapas (`resumable`), que serve para qualquer tamanho. @return array<string, mixed> o arquivo criado */
    public function upload(string $name, string $mime, string $bytes, ?string $folderId): array
    {
        $query = http_build_query(['uploadType' => 'resumable', 'fields' => self::FIELDS, 'supportsAllDrives' => 'true']);
        $start = $this->send(static fn ($h) => $h->withHeaders(['X-Upload-Content-Type' => $mime, 'X-Upload-Content-Length' => (string) strlen($bytes)])
            ->post(self::url('/upload/drive/v3/files?'.$query), ['name' => $name] + ($folderId !== null ? ['parents' => [$folderId]] : [])));
        $location = $start->header('Location');
        // O endereço do envio vem da resposta: só vale no mesmo servidor da API.
        if (parse_url($location, PHP_URL_HOST) !== parse_url(self::url(''), PHP_URL_HOST)) {
            throw Errors::upstream('O Google Drive não aceitou o envio agora. Tente de novo em instantes.');
        }

        return (array) $this->send(static fn ($h) => $h->withBody($bytes, $mime)->put($location), 120)->json();
    }
}
