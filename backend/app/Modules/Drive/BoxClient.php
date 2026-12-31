<?php

namespace App\Modules\Drive;

use App\Core\Errors\AppError;
use App\Core\Errors\Errors;
use App\Core\Support\Crypto;
use Generator;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Carbon;
use Illuminate\Support\Sleep;

/** API do Box (2.0). */
final class BoxClient extends CloudClient
{
    protected const NAME = 'Box';

    protected const CONFIG = 'box';

    /** Itens por página da janela de escolha. */
    private const PAGE = 100;

    /** Até onde a paginação do Box vai. */
    private const LAST = 10000;

    /** Acima disto, o Box pede o envio em partes. */
    private const UPLOAD_MB = 50;

    /** O código que o Box dá ao início do armazenamento. */
    private const ROOT = '0';

    /** Vezes, de 2 em 2 segundos, que se espera o Box converter em PDF. */
    private const WAITS = 8;

    /** Nomes numerados que se tentam quando o nome já existe na pasta. */
    private const COPIES = 5;

    protected static function reason(Response $r): string
    {
        $code = $r->json('code');

        return is_string($code) ? $code : '';
    }

    protected static function refusal(Response $r, string $reason): ?AppError
    {
        return match (true) {
            $r->status() === 404 => self::gone(),
            $reason === 'storage_limit_exceeded' => self::full(),
            $reason === 'file_size_limit_exceeded' => Errors::rule('DRIVE_TOO_LARGE', 'O arquivo passa do tamanho que o seu plano do Box aceita.'),
            in_array($reason, ['operation_blocked_temporary', 'name_temporarily_reserved'], true) => self::busy(),
            default => null,
        };
    }

    private static function gone(): AppError
    {
        return self::notFound('Este item não está mais no seu Box. Escolha-o de novo.');
    }

    /** @return array{email: string, name: ?string} a conta conectada */
    public function account(): array
    {
        $u = $this->send(static fn ($h) => $h->get(self::url('/2.0/users/me'), ['fields' => 'id,name,login']));

        return ['email' => mb_substr((string) $u->json('login'), 0, 320), 'name' => mb_substr((string) $u->json('name'), 0, 200) ?: null];
    }

    /** Ficam de fora os links da web, que o Box guarda ao lado dos arquivos. */
    public function browse(?string $folderId, string $search = '', ?string $next = null): array
    {
        $from = 0;
        if ($next !== null) {
            $saved = json_decode((string) Crypto::tryDecrypt($next), true);
            if (! is_array($saved) || count($saved) !== 3) {
                throw self::changed();
            }
            [$folderId, $search, $from] = $saved;
        }
        $query = ['fields' => 'id,type,name,size', 'limit' => self::PAGE, 'offset' => $from];
        $r = $this->send(static fn ($h) => $search !== ''
            ? $h->get(self::url('/2.0/search'), ['query' => $search, 'content_types' => 'name'] + $query)
            : $h->get(self::at($folderId).'/items', ['sort' => 'name', 'direction' => 'ASC'] + $query));
        $entries = (array) $r->json('entries');
        $items = array_filter($entries, static fn ($i) => is_array($i) && in_array($i['type'] ?? null, ['file', 'folder'], true));
        $more = $from + self::PAGE;

        return [
            'items' => array_map(static fn (array $i) => self::view($i) + ['size' => (int) ($i['size'] ?? 0), 'mimeType' => $i['type'] === 'folder' ? '' : self::mimeOf((string) $i['name'])], array_values($items)),
            'next' => $entries !== [] && $more < (int) $r->json('total_count') && $more <= self::LAST ? Crypto::encrypt((string) json_encode([$folderId, $search, $more])) : null,
        ];
    }

    /** Endereço de uma pasta: a do começo ou a do código. */
    private static function at(?string $folderId): string
    {
        return self::url('/2.0/folders/'.rawurlencode($folderId ?? self::ROOT));
    }

    /**
     * @param  array<string, mixed>  $i
     * @return array{id: string, name: string, url: string, folder: bool}
     */
    private static function view(array $i): array
    {
        $id = (string) ($i['id'] ?? '');
        $folder = ($i['type'] ?? null) === 'folder';

        return ['id' => $id, 'name' => (string) ($i['name'] ?? ''), 'url' => 'https://app.box.com/'.($folder ? 'folder/' : 'file/').rawurlencode($id), 'folder' => $folder];
    }

    /** No Box, arquivos e pastas têm endereços separados: aqui, só pastas, que são o que se vincula aos cadastros. */
    public function item(string $id): array
    {
        $r = $this->send(static fn ($h) => $h->get(self::at($id), ['fields' => 'id,type,name,item_status,permissions']));
        self::notTrashed($r);

        return self::view(['type' => 'folder'] + (array) $r->json()) + ['writable' => $r->json('permissions.can_upload') !== false];
    }

    private static function notTrashed(Response $r): void
    {
        // O início do armazenamento não tem situação.
        if (! in_array($r->json('item_status'), [null, 'active'], true)) {
            throw self::gone();
        }
    }

    private static function fileUrl(string $id): string
    {
        return self::url('/2.0/files/'.rawurlencode($id));
    }

    /** @return array{name: string, size: int, mimeType: string} */
    public function file(string $id): array
    {
        $r = $this->send(static fn ($h) => $h->get(self::fileUrl($id), ['fields' => 'id,name,size,item_status']));
        self::notTrashed($r);
        $name = (string) $r->json('name');

        return ['name' => $name, 'size' => (int) $r->json('size'), 'mimeType' => self::mimeOf($name)];
    }

    public function download(string $id): string
    {
        return $this->bytes(self::fileUrl($id).'/content') ?? throw Errors::forbidden('O Box não permite baixar este arquivo.', 'DRIVE_FORBIDDEN');
    }

    /** O Box manda para outro endereço, que já autoriza sozinho: o token não segue para lá. */
    private function bytes(string $url): ?string
    {
        $r = $this->send(static fn ($h) => $h->accept('*/*')->get($url), 90, redirect: true);
        if ($r->status() === 202) {
            throw self::preparing();
        }

        return $r->redirect() ? self::fetch($r->header('Location')) : $r->body();
    }

    /** O arquivo do Office convertido em PDF pelo Box, que o monta a pedido, ou null se ele não o converte. */
    public function pdf(string $id): ?string
    {
        $entries = (array) $this->send(static fn ($h) => $h->withHeaders(['x-rep-hints' => '[pdf]'])->get(self::fileUrl($id), ['fields' => 'representations']))->json('representations.entries');
        $pdf = array_find($entries, static fn ($e) => is_array($e) && ($e['representation'] ?? null) === 'pdf');
        for ($n = 0; ! in_array($state = $pdf['status']['state'] ?? 'error', ['success', 'viewable'], true); $n++) {
            if ($state === 'error') {
                return null;
            }
            if ($n === self::WAITS) {
                throw self::preparing();
            }
            if ($n > 0) {
                Sleep::for(2)->seconds();
            }
            // Perguntar também é o que faz o Box começar.
            $url = self::own($pdf['info']['url'] ?? null);
            $pdf = array_replace($pdf, (array) $this->send(static fn ($h) => $h->get($url))->json());
        }
        $bytes = $this->bytes(self::own(str_replace('{+asset_path}', '', (string) ($pdf['content']['url_template'] ?? ''))));

        return $bytes !== null && str_starts_with($bytes, '%PDF') ? $bytes : null;
    }

    /** O token só vai a endereços do Box, mesmo quando é ele que diz qual. */
    private static function own(mixed $url): string
    {
        return is_string($url) && (preg_match('#^https://([a-z0-9-]+\.)*(box|boxcloud)\.com/#D', $url) || str_starts_with($url, self::url('/'))) ? $url : throw self::unreachable();
    }

    /**
     * O que já está na pasta com o nome; null: a recusa foi outra. Para um arquivo, o Box devolve um só; para uma pasta, uma lista.
     *
     * @return array<string, mixed>|null
     */
    private static function conflict(Response $r): ?array
    {
        if ($r->status() !== 409) {
            return null;
        }
        if (self::reason($r) !== 'item_name_in_use') {
            throw self::failure($r);
        }
        $there = (array) $r->json('context_info.conflicts');

        return array_is_list($there) ? (array) ($there[0] ?? []) : $there;
    }

    /**
     * O Box não numera sozinho os nomes repetidos: "Contrato.pdf", "Contrato (2).pdf" e, com todos ocupados, a data e a hora. Ele
     * também recusa os caracteres de 4 bytes, como os emojis.
     *
     * @return Generator<int, string>
     */
    private static function names(string $name): Generator
    {
        $name = self::cleanName((string) preg_replace('/[\x{10000}-\x{10FFFF}]/u', '', $name));
        $ext = self::extension($name);
        $base = substr($name, 0, strlen($name) - strlen($ext));
        yield $name;
        for ($n = 2; $n <= self::COPIES; $n++) {
            yield "$base ($n)$ext";
        }
        yield $base.' ('.Carbon::now('America/Sao_Paulo')->format('d-m-Y H\hi\ms\s').')'.$ext;
    }

    private static function crowded(): AppError
    {
        return Errors::rule('DRIVE_NAME_TAKEN', 'O Box já tem muitos itens com este nome. Escolha outra pasta.');
    }

    public function createFolder(string $name): array
    {
        foreach (self::names($name) as $try) {
            $r = $this->send(static fn ($h) => $h->post(self::url('/2.0/folders?fields=id,type,name'), ['name' => $try, 'parent' => ['id' => self::ROOT]]), accept: [409]);
            if (self::conflict($r) === null) {
                return self::view(['type' => 'folder'] + (array) $r->json());
            }
        }
        throw self::crowded();
    }

    /** O mesmo arquivo, com o mesmo nome, não vira cópia; um diferente sai com um número. */
    public function upload(string $name, string $mime, string $bytes, ?string $folderId): array
    {
        self::fitsUpload($bytes, self::UPLOAD_MB);
        $parent = ['id' => $folderId ?? self::ROOT];
        $url = rtrim((string) config('orvya.box.upload_url'), '/').'/files/content';
        foreach (self::names($name) as $try) {
            // Pergunta antes: mandar o arquivo inteiro só para ouvir que o nome existe custaria caro.
            $r = $this->send(static fn ($h) => $h->send('OPTIONS', self::url('/2.0/files/content'), ['json' => ['name' => $try, 'parent' => $parent, 'size' => strlen($bytes)]]), accept: [409]);
            if ($r->successful()) {
                $r = $this->send(static fn ($h) => $h->attach('attributes', (string) json_encode(['name' => $try, 'parent' => $parent]))
                    ->attach('file', $bytes, 'arquivo', ['Content-Type' => $mime])->post($url), 120, accept: [409]);
            }
            $there = self::conflict($r);
            if ($there === null) {
                return self::view(['type' => 'file'] + (array) $r->json('entries.0'));
            }
            if (($there['type'] ?? null) === 'file' && ($there['sha1'] ?? null) === sha1($bytes)) {
                return self::view(['name' => $try] + $there);
            }
        }
        throw self::crowded();
    }
}
