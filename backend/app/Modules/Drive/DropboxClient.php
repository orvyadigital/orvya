<?php

namespace App\Modules\Drive;

use App\Core\Errors\AppError;
use App\Core\Errors\Errors;
use App\Core\Support\Crypto;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Str;

/** API do Dropbox (v2). Quase toda recusa vem como 409, com o motivo em `error_summary`. */
final class DropboxClient extends CloudClient
{
    protected const NAME = 'Dropbox';

    protected const CONFIG = 'dropbox';

    /** O Dropbox não ordena a lista: cada página vem grande e sai daqui em ordem de nome. */
    private const PAGE = 1000;

    /** Maior arquivo que o Dropbox recebe num pedido só. */
    private const UPLOAD_MB = 150;

    /** Os pedidos de "próxima página", da pasta e da pesquisa. */
    private const MORE = ['/files/list_folder/continue', '/files/search/continue_v2'];

    protected static function reason(Response $r): string
    {
        $summary = $r->json('error_summary');

        return is_string($summary) ? Str::limit(trim(Str::before($summary, '..'), '/. '), 80, '') : '';
    }

    protected static function refusal(Response $r, string $reason): ?AppError
    {
        $has = static fn (string ...$codes): bool => array_any($codes, static fn (string $c) => str_contains($reason, $c));

        return match (true) {
            $has('not_found', 'malformed_path') => self::notFound('Este item não está mais no seu Dropbox. Escolha-o de novo.'),
            str_starts_with($reason, 'reset') => self::changed(),
            $has('insufficient_space') => self::full(),
            $has('upload_traffic_limit') => Errors::rule('DRIVE_FULL', 'O seu Dropbox chegou ao limite de envios do mês.'),
            $has('too_many') => self::busy(),
            $has('no_write_permission', 'access_restricted') => Errors::forbidden('O Dropbox não permitiu gravar nesta pasta com a sua conta.', 'DRIVE_FORBIDDEN'),
            $has('restricted_content', 'unsupported_file') => Errors::forbidden('O Dropbox não permite baixar este arquivo.', 'DRIVE_FORBIDDEN'),
            default => null,
        };
    }

    /**
     * @param  array<string, mixed>  $ask
     * @param  list<int>  $accept
     */
    private function call(string $path, array $ask, array $accept = []): Response
    {
        return $this->send(static fn ($h) => $h->post(self::url("/2$path"), $ask), accept: $accept);
    }

    /**
     * Pedido com arquivo, em outro servidor do Dropbox: o que se pede vai num cabeçalho, que só leva ASCII (o `json_encode` já
     * escapa o resto).
     *
     * @param  array<string, mixed>  $ask
     * @param  list<int>  $accept
     */
    private function content(string $path, array $ask, string $body = '', array $accept = []): Response
    {
        $url = rtrim((string) config('orvya.dropbox.content_url'), '/')."/2$path";

        return $this->send(static fn ($h) => $h->accept('*/*')->withHeaders(['Dropbox-API-Arg' => (string) json_encode($ask)])
            ->withBody($body, 'application/octet-stream')->post($url), 120, accept: $accept);
    }

    /** @return array{email: string, name: ?string} a conta conectada */
    public function account(): array
    {
        $u = $this->send(static fn ($h) => $h->withBody('null', 'application/json')->post(self::url('/2/users/get_current_account')));

        return ['email' => mb_substr((string) $u->json('email'), 0, 320), 'name' => mb_substr((string) $u->json('name.display_name'), 0, 200) ?: null];
    }

    /** Ficam de fora os documentos do Paper e do Google guardados no Dropbox, que não se baixam. */
    public function browse(?string $folderId, string $search = '', ?string $next = null): array
    {
        [$path, $ask] = match (true) {
            $next !== null => self::more($next),
            $search !== '' => ['/files/search_v2', ['query' => $search, 'options' => ['filename_only' => true, 'max_results' => 100, 'file_status' => 'active']]],
            default => ['/files/list_folder', ['path' => $folderId === null ? '' : self::id($folderId), 'limit' => self::PAGE, 'include_non_downloadable_files' => false]],
        };
        $r = $this->call($path, $ask);
        $search = str_contains($path, 'search');
        $entries = array_map(static fn ($e) => $search ? ($e['metadata']['metadata'] ?? null) : $e, (array) $r->json($search ? 'matches' : 'entries'));
        $entries = array_filter($entries, static fn ($e) => is_array($e) && (self::isFolder($e) || (($e['.tag'] ?? null) === 'file' && ($e['is_downloadable'] ?? true))));
        usort($entries, static fn (array $a, array $b) => strnatcmp(Str::lower(Str::ascii((string) $a['name'])), Str::lower(Str::ascii((string) $b['name']))));
        $cursor = $r->json('cursor');

        return [
            'items' => array_map(static fn (array $e) => self::view($e) + ['size' => (int) ($e['size'] ?? 0), 'mimeType' => self::isFolder($e) ? '' : self::mimeOf((string) $e['name'])], $entries),
            'next' => $r->json('has_more') && is_string($cursor) && $cursor !== '' ? Crypto::encrypt((string) json_encode([self::MORE[$search ? 1 : 0], $cursor])) : null,
        ];
    }

    /** @return array{0: string, 1: array{cursor: string}} */
    private static function more(string $next): array
    {
        $page = json_decode((string) Crypto::tryDecrypt($next), true);
        if (! is_array($page) || ! in_array($page[0] ?? null, self::MORE, true) || ! is_string($page[1] ?? null)) {
            throw self::changed();
        }

        return [$page[0], ['cursor' => $page[1]]];
    }

    /** O código de um item. O Dropbox também aceitaria um caminho aqui, que o Orvya nunca manda. */
    private static function id(string $id): string
    {
        return str_starts_with($id, 'id:') ? $id : throw self::notFound('Este item não está mais no seu Dropbox. Escolha-o de novo.');
    }

    /** @return array<string, mixed> os dados do item como o Dropbox os devolve */
    private function metadata(string $id): array
    {
        return (array) $this->call('/files/get_metadata', ['path' => self::id($id)])->json();
    }

    /** @param  array<string, mixed>  $e */
    private static function isFolder(array $e): bool
    {
        return ($e['.tag'] ?? null) === 'folder';
    }

    public function item(string $id): array
    {
        $e = $this->metadata($id);

        // Pasta compartilhada em que a pessoa só pode ver.
        return self::view($e) + ['writable' => ($e['sharing_info']['read_only'] ?? false) !== true];
    }

    /** @return array{name: string, size: int, mimeType: string} */
    public function file(string $id): array
    {
        $e = $this->metadata($id);
        if (($e['.tag'] ?? null) !== 'file') {
            throw Errors::rule('DRIVE_UNSUPPORTED', 'Escolha um arquivo, e não uma pasta.');
        }
        $name = (string) ($e['name'] ?? '');

        return ['name' => $name, 'size' => (int) ($e['size'] ?? 0), 'mimeType' => self::mimeOf($name)];
    }

    /**
     * O Dropbox não devolve o endereço da página do item: é o da pasta, com o arquivo aberto.
     *
     * @param  array<string, mixed>  $e
     * @return array{id: string, name: string, url: string, folder: bool}
     */
    private static function view(array $e): array
    {
        $name = (string) ($e['name'] ?? '');
        $path = explode('/', (string) ($e['path_display'] ?? "/$name"));
        $folder = self::isFolder($e);
        $file = $folder ? '' : (string) array_pop($path);

        return [
            'id' => (string) ($e['id'] ?? ''), 'name' => $name, 'folder' => $folder,
            'url' => 'https://www.dropbox.com/home'.implode('/', array_map(rawurlencode(...), $path)).($folder ? '' : '?preview='.rawurlencode($file)),
        ];
    }

    public function download(string $id): string
    {
        return $this->content('/files/download', ['path' => self::id($id)])->body();
    }

    /** O Word ou a apresentação convertidos em PDF pelo Dropbox, ou null se ele não os converte. */
    public function pdf(string $id): ?string
    {
        $r = $this->content('/files/get_preview', ['path' => self::id($id)], accept: [409]);
        if ($r->status() === 409) {
            $reason = self::reason($r);

            return match (true) {
                str_contains($reason, 'in_progress') => throw self::preparing(),
                str_starts_with($reason, 'path') => throw self::failure($r),
                default => null,
            };
        }

        return str_starts_with($r->body(), '%PDF') ? $r->body() : null;
    }

    public function createFolder(string $name): array
    {
        $made = (array) $this->call('/files/create_folder_v2', ['path' => '/'.self::cleanName($name), 'autorename' => true])->json('metadata');

        return self::view(['.tag' => 'folder'] + $made);
    }

    /** O mesmo arquivo, com o mesmo nome, não vira cópia: o Dropbox devolve o que já está lá. Um diferente sai com um número. */
    public function upload(string $name, string $mime, string $bytes, ?string $folderId): array
    {
        self::fitsUpload($bytes, self::UPLOAD_MB);
        $folder = '';
        if ($folderId !== null) {
            // Sem o caminho, a pasta compartilhada saiu do Dropbox da pessoa.
            $folder = $this->metadata($folderId)['path_lower'] ?? null;
            if (! is_string($folder)) {
                throw self::notFound('Esta pasta não está mais no seu Dropbox.');
            }
        }
        $ask = ['path' => $folder.'/'.self::cleanName($name), 'mode' => 'add', 'autorename' => true, 'mute' => true];

        return self::view((array) $this->content('/files/upload', $ask, $bytes)->json());
    }
}
