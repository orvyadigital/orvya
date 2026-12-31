<?php

namespace App\Modules\Drive;

use App\Core\Errors\AppError;
use App\Core\Errors\Errors;
use App\Core\Support\Crypto;
use Illuminate\Http\Client\Response;

/** API do Google Drive (v3). */
final class DriveClient extends CloudClient
{
    protected const NAME = 'Google Drive';

    protected const CONFIG = 'google_drive';

    private const FOLDER = 'application/vnd.google-apps.folder';

    private const FIELDS = 'id,name,mimeType,size,webViewLink,trashed,capabilities(canDownload)';

    /** Itens por página da janela de escolha. */
    private const PAGE = 100;

    /** A pasta que não existe no Drive: o que outras pessoas compartilharam com a conta. */
    private const SHARED = 'shared';

    /** Documentos do próprio Google que o Orvya sabe trazer; os outros (formulários, atalhos…) ficam de fora. */
    private const NATIVE = ['folder', 'document', 'spreadsheet', 'presentation'];

    protected static function reason(Response $r): string
    {
        return (string) ($r->json('error.errors.0.reason') ?? '');
    }

    protected static function refusal(Response $r, string $reason): ?AppError
    {
        return match (true) {
            // Conta conectada antes de a janela do Orvya pedir a leitura.
            in_array($reason, ['insufficientPermissions', 'insufficientScopes'], true) => Errors::rule('DRIVE_RECONNECT', 'Conecte o Google Drive de novo para continuar.'),
            $r->status() === 404 => self::notFound('O Orvya não tem acesso a este item do Google Drive. Escolha-o de novo na janela do Google Drive.'),
            $reason === 'exportSizeLimitExceeded' => Errors::rule('DRIVE_EXPORT_TOO_LARGE', 'Este documento do Google é grande demais para ser convertido (o limite do Google é 10 MB). Baixe-o pelo Google Drive e envie o arquivo.'),
            $reason === 'storageQuotaExceeded' => self::full(),
            in_array($reason, ['userRateLimitExceeded', 'rateLimitExceeded'], true) => self::busy(),
            default => null,
        };
    }

    /** @return array{email: string, name: ?string} a conta conectada */
    public function account(): array
    {
        $u = (array) $this->send(static fn ($h) => $h->get(self::url('/drive/v3/about'), ['fields' => 'user(displayName,emailAddress)']))->json('user');

        return ['email' => mb_substr((string) ($u['emailAddress'] ?? ''), 0, 320), 'name' => isset($u['displayName']) ? mb_substr((string) $u['displayName'], 0, 200) : null];
    }

    /**
     * Uma página de uma pasta (sem ela, o Meu Drive) ou da pesquisa. A pasta, a pesquisa e a marca da página seguinte vão
     * cifradas para a tela e voltam.
     *
     * @return array{items: list<array{id: string, name: string, url: string, folder: bool, size: int, mimeType: string}>, next: ?string}
     */
    public function browse(?string $folderId, string $search = '', ?string $next = null): array
    {
        $page = null;
        if ($next !== null) {
            $saved = json_decode((string) Crypto::tryDecrypt($next), true);
            if (! is_array($saved)) {
                throw Errors::field('next', 'A lista mudou. Abra a pasta de novo.');
            }
            [$folderId, $search, $page] = $saved;
        }
        $term = static fn (string $v): string => "'".addcslashes($v, "\\'")."'";
        $q = match (true) {
            $search !== '' => 'name contains '.$term($search),
            $folderId === self::SHARED => 'sharedWithMe = true',
            default => $term($folderId ?? 'root').' in parents',
        };
        $query = ['q' => $q.' and trashed = false', 'pageSize' => self::PAGE, 'orderBy' => 'folder,name', 'fields' => 'nextPageToken,files(id,name,mimeType,size,webViewLink)', 'supportsAllDrives' => 'true', 'includeItemsFromAllDrives' => 'true'];
        $r = (array) $this->send(static fn ($h) => $h->get(self::url('/drive/v3/files'), $query + ($page !== null ? ['pageToken' => $page] : [])))->json();
        $items = array_values(array_filter((array) ($r['files'] ?? []), static function ($f): bool {
            $type = (string) (is_array($f) ? ($f['mimeType'] ?? '') : '');

            return $type !== '' && (! str_starts_with($type, 'application/vnd.google-apps.') || in_array(substr($type, strrpos($type, '.') + 1), self::NATIVE, true));
        }));
        $items = array_map(static fn (array $f) => self::view($f) + ['size' => (int) ($f['size'] ?? 0), 'mimeType' => (string) $f['mimeType']], $items);
        // No começo do Meu Drive, a entrada para o que foi compartilhado com a pessoa.
        if ($next === null && $search === '' && $folderId === null) {
            array_unshift($items, ['id' => self::SHARED, 'name' => 'Compartilhados comigo', 'url' => '', 'folder' => true, 'size' => 0, 'mimeType' => self::FOLDER]);
        }
        $more = $r['nextPageToken'] ?? null;

        return ['items' => $items, 'next' => is_string($more) && $more !== '' ? Crypto::encrypt((string) json_encode([$folderId, $search, $more])) : null];
    }

    /** @return array<string, mixed> os dados do arquivo como o Google os devolve */
    public function file(string $id): array
    {
        $f = (array) $this->send(static fn ($h) => $h->get(self::url('/drive/v3/files/'.rawurlencode($id)), ['fields' => self::FIELDS, 'supportsAllDrives' => 'true']))->json();
        if (! empty($f['trashed'])) {
            throw self::notFound('Este item está na lixeira do Google Drive.');
        }

        return $f;
    }

    public function item(string $id): array
    {
        return self::view($this->file($id));
    }

    /**
     * @param  array<string, mixed>  $f
     * @return array{id: string, name: string, url: string, folder: bool}
     */
    private static function view(array $f): array
    {
        return ['id' => (string) ($f['id'] ?? ''), 'name' => (string) ($f['name'] ?? ''), 'url' => (string) ($f['webViewLink'] ?? ''), 'folder' => ($f['mimeType'] ?? null) === self::FOLDER];
    }

    public function download(string $id): string
    {
        return $this->send(static fn ($h) => $h->get(self::url('/drive/v3/files/'.rawurlencode($id)), ['alt' => 'media', 'supportsAllDrives' => 'true']), 90)->body();
    }

    public function export(string $id, string $mime): string
    {
        return $this->send(static fn ($h) => $h->get(self::url('/drive/v3/files/'.rawurlencode($id).'/export'), ['mimeType' => $mime]), 90)->body();
    }

    public function createFolder(string $name): array
    {
        return self::view((array) $this->send(static fn ($h) => $h->post(self::url('/drive/v3/files?'.http_build_query(['fields' => self::FIELDS, 'supportsAllDrives' => 'true'])), ['name' => $name, 'mimeType' => self::FOLDER]))->json());
    }

    /** Envio em duas etapas (`resumable`), que serve para qualquer tamanho. */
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

        return self::view((array) $this->send(static fn ($h) => $h->withBody($bytes, $mime)->put($location), 120)->json());
    }
}
