<?php

namespace App\Modules\Drive;

use App\Core\Errors\AppError;
use App\Core\Errors\Errors;
use App\Core\Support\Crypto;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Http;
use Throwable;

/**
 * API do OneDrive, pessoal ou de empresa, pelo Microsoft Graph (v1.0). Só o armazenamento da própria pessoa: os atalhos para o
 * de outra ficam de fora, porque a permissão pedida não os alcança.
 */
final class OneDriveClient extends CloudClient
{
    protected const NAME = 'OneDrive';

    protected const CONFIG = 'onedrive';

    /** Itens por página da janela de escolha. */
    private const PAGE = 100;

    private const LIST_FIELDS = 'id,name,size,webUrl,file,folder,remoteItem,malware';

    protected static function reason(Response $r): string
    {
        return (string) ($r->json('error.code') ?? '');
    }

    protected static function refusal(Response $r, string $reason): ?AppError
    {
        return match (true) {
            // Um código que é do OneDrive de outra pessoa volta como pedido inválido.
            $r->status() === 404, $r->status() === 400 && in_array($reason, ['invalidRequest', 'BadRequest'], true) => self::notFound('Este item não está mais no seu OneDrive. Escolha-o de novo.'),
            $r->status() === 507, in_array($reason, ['quotaLimitReached', 'insufficientStorage'], true) => self::full(),
            $r->status() === 423 => Errors::rule('DRIVE_LOCKED', 'Este item do OneDrive está bloqueado agora. Feche-o nos outros programas e tente de novo.'),
            default => null,
        };
    }

    /** Endereço de um item: a raiz ou o código dele. */
    private static function at(?string $id): string
    {
        return '/me/drive/'.($id === null ? 'root' : 'items/'.rawurlencode($id));
    }

    /** A conta tem um OneDrive? Sem ele, `DRIVE_NOT_FOUND`. */
    public function check(): void
    {
        try {
            $this->send(static fn ($h) => $h->get(self::url('/me/drive'), ['$select' => 'id']));
        } catch (AppError $e) {
            // Conta de empresa sem licença do OneDrive: a Microsoft responde que não existe ou que não pode.
            throw $e->errorCode === 'DRIVE_FORBIDDEN' ? self::notFound('Esta conta da Microsoft não tem o OneDrive.') : $e;
        }
    }

    /**
     * Uma página de uma pasta (sem ela, a raiz) ou da pesquisa no OneDrive todo. O endereço da página seguinte é o que a
     * Microsoft devolve, cifrado para ir à tela e voltar.
     *
     * @return array{items: list<array{id: string, name: string, url: string, folder: bool, size: int, mimeType: string}>, next: ?string}
     */
    public function browse(?string $folderId, string $search = '', ?string $next = null): array
    {
        if ($next !== null) {
            $url = (string) Crypto::tryDecrypt($next);
            if (! str_starts_with($url, self::url('/'))) {
                throw Errors::field('next', 'A lista mudou. Abra a pasta de novo.');
            }
        } else {
            $path = $search !== '' ? "/me/drive/root/search(q='".rawurlencode(str_replace("'", "''", $search))."')" : self::at($folderId).'/children';
            $url = self::url($path).'?'.http_build_query(['$top' => self::PAGE, '$select' => self::LIST_FIELDS] + ($search === '' ? ['$orderby' => 'name'] : []), '', '&', PHP_QUERY_RFC3986);
        }
        $page = (array) $this->send(static fn ($h) => $h->get($url))->json();
        $items = array_filter((array) ($page['value'] ?? []), static fn ($i) => is_array($i) && empty($i['remoteItem']) && empty($i['malware']) && (isset($i['file']) || isset($i['folder'])));
        $more = $page['@odata.nextLink'] ?? null;

        return [
            'items' => array_map(static fn (array $i) => self::view($i) + ['size' => (int) ($i['size'] ?? 0), 'mimeType' => (string) ($i['file']['mimeType'] ?? '')], array_values($items)),
            'next' => is_string($more) && $more !== '' ? Crypto::encrypt($more) : null,
        ];
    }

    /** @return array<string, mixed> os dados do item como a Microsoft os devolve */
    public function file(string $id): array
    {
        $f = (array) $this->send(static fn ($h) => $h->get(self::url(self::at($id))))->json();
        if (isset($f['deleted']) || isset($f['remoteItem'])) {
            throw self::notFound('Este item não está mais no seu OneDrive. Escolha-o de novo.');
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
        return ['id' => (string) ($f['id'] ?? ''), 'name' => (string) ($f['name'] ?? ''), 'url' => (string) ($f['webUrl'] ?? ''), 'folder' => isset($f['folder'])];
    }

    /** O conteúdo, pelo endereço de curta duração que vem nos dados do arquivo. @param  array<string, mixed>  $f */
    public function download(array $f): string
    {
        return self::fetch($f['@microsoft.graph.downloadUrl'] ?? null) ?? throw Errors::forbidden('O OneDrive não permite baixar este arquivo.', 'DRIVE_FORBIDDEN');
    }

    /** O arquivo do Office convertido em PDF pela Microsoft, ou null se ela não o converte. */
    public function pdf(string $id): ?string
    {
        $r = $this->convert($id);
        $bytes = $r === null ? null : ($r->redirect() ? self::fetch($r->header('Location')) : $r->body());

        return $bytes !== null && str_starts_with($bytes, '%PDF') ? $bytes : null;
    }

    private function convert(string $id): ?Response
    {
        try {
            return $this->send(static fn ($h) => $h->get(self::url(self::at($id).'/content'), ['format' => 'pdf']), 60, redirect: true);
        } catch (AppError $e) {
            // Os outros motivos (reconectar, não existe, pedidos demais) seguem como são.
            return $e->errorCode === self::unreachable()->errorCode ? null : throw $e;
        }
    }

    /** Baixa de um endereço já autorizado pela Microsoft, em outro servidor dela: sem o token, e só por HTTPS. */
    private static function fetch(mixed $url): ?string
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

    public function createFolder(string $name): array
    {
        return self::view((array) $this->send(static fn ($h) => $h->post(self::url(self::at(null).'/children'), ['name' => self::cleanName($name), 'folder' => new \stdClass, '@microsoft.graph.conflictBehavior' => 'rename']))->json());
    }

    /** Envio num pedido só, que a Microsoft aceita até 250 MB. Um nome repetido na pasta sai com um número. */
    public function upload(string $name, string $mime, string $bytes, ?string $folderId): array
    {
        $url = self::url(self::at($folderId).':/'.rawurlencode(self::cleanName($name)).':/content').'?'.http_build_query(['@microsoft.graph.conflictBehavior' => 'rename']);

        return self::view((array) $this->send(static fn ($h) => $h->withBody($bytes, $mime)->put($url), 120)->json());
    }

    /** O OneDrive recusa alguns caracteres e os nomes que o Windows reserva. */
    private static function cleanName(string $name): string
    {
        $ext = preg_match('/\.[A-Za-z0-9]{1,5}$/D', $name, $m) ? $m[0] : '';
        $base = (string) preg_replace('~["*:<>?/\\\\|\x00-\x1F]+~', '-', substr($name, 0, strlen($name) - strlen($ext)));
        $base = trim(mb_substr((string) preg_replace('/^[~$\s.]+/', '', $base), 0, 180), " .\t");

        return ($base === '' || preg_match('/^(con|prn|aux|nul|com\d|lpt\d|desktop)$/iD', $base) ? trim("Documento $base") : $base).$ext;
    }
}
