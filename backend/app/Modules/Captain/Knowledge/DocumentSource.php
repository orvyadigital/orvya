<?php

namespace App\Modules\Captain\Knowledge;

use App\Core\Errors\AppError;
use App\Core\Errors\Errors;
use App\Core\Services\StorageService;
use App\Core\Support\Crypto;
use App\Models\CaptainDocument;
use App\Modules\Captain\Office\OfficeChatAttachments;
use DOMDocument;
use DOMNode;
use DOMText;
use GuzzleHttp\Exception\ResponseException;
use GuzzleHttp\Psr7\Uri;
use GuzzleHttp\Psr7\UriResolver;
use GuzzleHttp\Psr7\Utils;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\PendingRequest;
use Illuminate\Http\Client\RequestException;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * De onde vem o conteúdo de um documento da base: a página da web (URL), o arquivo guardado (UPLOAD) ou o texto colado
 * (TEXT).
 *
 * O Chatwoot roda um crawler próprio (`SinglePageFetcher` com Firecrawl ou o rastreador simples) e espera texto para
 * gerar as FAQs. Aqui o equivalente da stack é mais curto: página da web vira texto com o DOM que já vem no PHP, e
 * **PDF vai direto ao Claude como anexo**, do mesmo jeito que o chat do Orvya IA já manda PDF (
 * {@see OfficeChatAttachments}). Isso evita um extrator de PDF só para esta etapa e lê
 * também o PDF digitalizado, que extrator de texto não lê.
 */
class DocumentSource
{
    /** Teto do texto guardado, como o `content` do Chatwoot. */
    public const MAX_CONTENT = 200_000;

    public const UPLOAD_TEXT_TYPES = ['text/plain', 'text/markdown', 'text/csv', 'application/json', 'text/xml', 'application/xml'];

    public const UPLOAD_PDF_TYPE = 'application/pdf';

    public const MAX_UPLOAD = 10 * 1024 * 1024;

    /** Tempo de espera da página e teto do corpo baixado. */
    private const FETCH_TIMEOUT = 20;

    private const MAX_DOWNLOAD = 5 * 1024 * 1024;

    /** Desvios de endereço seguidos até a página. */
    private const MAX_REDIRECTS = 3;

    /** Tags cujo texto não é conteúdo da página. */
    private const DROP_TAGS = ['script', 'style', 'noscript', 'nav', 'header', 'footer', 'aside', 'form', 'svg', 'iframe', 'template'];

    /** Tags que terminam um parágrafo no texto extraído. */
    private const BLOCK_TAGS = ['p', 'div', 'section', 'article', 'br', 'li', 'tr', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote', 'pre', 'td', 'th'];

    public function __construct(private StorageService $storage) {}

    /**
     * O conteúdo do documento para a geração das FAQs: o texto e, quando for PDF, o anexo que vai ao modelo.
     *
     * @return array{text: string, attachments: list<array{name: string, mime: string, bytes: string}>}
     */
    public function read(CaptainDocument $d): array
    {
        return match ($d->kind) {
            'TEXT' => ['text' => $d->content, 'attachments' => []],
            'URL' => ['text' => $this->fetchUrl((string) $d->sourceUrl), 'attachments' => []],
            'UPLOAD' => $this->readUpload($d),
            default => throw Errors::rule('CAPTAIN_DOCUMENT_KIND', 'Tipo de documento desconhecido.'),
        };
    }

    /**
     * @return array{text: string, attachments: list<array{name: string, mime: string, bytes: string}>}
     */
    private function readUpload(CaptainDocument $d): array
    {
        $key = (string) $d->storageKey;
        try {
            $bytes = Crypto::decryptBuffer($this->storage->getBuffer($key));
        } catch (Throwable $e) {
            Log::warning('Assistente: o arquivo do documento não pôde ser lido', ['documento' => $d->id, 'mensagem' => $e->getMessage()]);
            throw Errors::upstream('Não foi possível ler o arquivo do documento. Envie-o de novo.');
        }
        if ($d->mimeType === self::UPLOAD_PDF_TYPE) {
            // O PDF vai inteiro ao modelo; o texto guardado é só o nome, para a tela.
            return ['text' => '', 'attachments' => [['name' => $d->title, 'mime' => self::UPLOAD_PDF_TYPE, 'bytes' => $bytes]]];
        }

        return ['text' => self::cut(self::utf8($bytes)), 'attachments' => []];
    }

    /**
     * O texto de um arquivo ou de uma página, em UTF-8. O TXT e o CSV feitos no Windows vêm muitas vezes em Windows-1252, e
     * o "Texto Unicode" do Excel, em UTF-16 com a marca no começo.
     */
    public static function utf8(string $bytes): string
    {
        $utf16 = match (substr($bytes, 0, 2)) {
            "\xFF\xFE" => 'UTF-16LE',
            "\xFE\xFF" => 'UTF-16BE',
            default => null,
        };
        if ($utf16 !== null) {
            return mb_convert_encoding(substr($bytes, 2), 'UTF-8', $utf16);
        }
        // Com acento em UTF-8 no texto, um byte estragado no meio não muda a leitura do resto.
        $utf8 = mb_check_encoding($bytes, 'UTF-8') || preg_match('/\xC3[\x80-\xBF]/', $bytes) === 1;

        return mb_convert_encoding($bytes, 'UTF-8', $utf8 ? 'UTF-8' : 'Windows-1252');
    }

    /** Baixa a página e devolve o texto. */
    public function fetchUrl(string $url): string
    {
        try {
            $r = self::follow($url);
        } catch (AppError $e) {
            throw $e;
        } catch (Throwable $e) {
            Log::warning('Assistente: a página da base de conhecimento não abriu', ['endereco' => $url, 'mensagem' => $e->getMessage()]);
            throw Errors::upstream('Não foi possível abrir o endereço. Confira se a página está no ar e tente de novo.');
        }
        if (! $r->successful()) {
            throw Errors::upstream(match (true) {
                in_array($r->status(), [404, 410], true) => 'A página não existe mais nesse endereço. Confira o endereço.',
                in_array($r->status(), [401, 403], true) => 'A página não permite a leitura por outros sistemas. Cole o texto dela.',
                default => 'A página não abriu agora. Tente de novo mais tarde.',
            });
        }
        $body = $r->body();
        $type = strtolower((string) $r->header('Content-Type'));
        // Do HTML em outra codificação, quem cuida é o próprio leitor de HTML.
        $text = str_contains($type, 'text/html') || str_contains($type, 'application/xhtml')
            ? self::htmlToText($body)
            : trim(self::utf8($body));
        if ($text === '') {
            throw Errors::rule('CAPTAIN_DOCUMENT_EMPTY', 'Não foi encontrado texto nesse endereço. Confira o endereço ou cole o texto.');
        }

        return self::cut($text);
    }

    /** Pede a página e segue os desvios dela: cada endereço do caminho passa pela mesma conferência do primeiro. */
    private static function follow(string $url): Response
    {
        $addresses = self::assertPublicHttpUrl($url);
        for ($hop = 0; ; $hop++) {
            $request = Http::timeout(self::FETCH_TIMEOUT)->withHeaders(['Accept' => 'text/html,text/plain;q=0.9', 'User-Agent' => 'Orvya-Captain/1.0']);
            $r = self::open($request, 'GET', $url, $addresses, self::MAX_DOWNLOAD);
            $location = in_array($r->status(), [301, 302, 303, 307, 308], true) ? (string) $r->header('Location') : '';
            if ($location === '' || $hop === self::MAX_REDIRECTS) {
                return $r;
            }
            $url = (string) UriResolver::resolve(new Uri($url), new Uri($location));
            try {
                $addresses = self::assertPublicHttpUrl($url);
            } catch (AppError) {
                throw Errors::upstream('A página leva a outro endereço, que não é público. Confira o endereço.');
            }
        }
    }

    /**
     * Faz o pedido a um endereço já conferido, sem seguir desvio. Resposta maior que o teto: a transferência para ali
     * e vale o começo dela, sem caractere partido.
     *
     * @param  list<string>  $addresses  os IPs de assertPublicHttpUrl()
     */
    public static function open(PendingRequest $request, string $method, string $url, array $addresses, int $max): Response
    {
        $sink = fopen('php://temp', 'w+');
        $full = false;
        $request->withOptions([
            'allow_redirects' => false,
            'curl' => [CURLOPT_RESOLVE => [self::pinned($url, $addresses)]],
            'sink' => $sink,
            // Conta também o que foi gravado: a resposta compactada cresce ao abrir.
            'progress' => static function (int $total, int $received) use ($sink, $max, &$full): bool {
                return $full = max($received, (int) ftell($sink)) > $max;
            },
        ]);
        try {
            $response = $request->send($method, $url)->toPsrResponse();
        } catch (ConnectionException|RequestException $e) {
            $cause = $e->getPrevious();
            $response = match (true) {
                ! $full => throw $e,
                $e instanceof RequestException => $e->response->toPsrResponse(),
                $cause instanceof ResponseException => $cause->getResponse(),
                default => throw $e,
            };
        }
        $body = $response->getBody();
        if ($body->isSeekable()) {
            $body->rewind();
        }

        return new Response($response->withBody(Utils::streamFor(mb_strcut(Utils::copyToString($body, $max + 1), 0, $max, 'UTF-8'))));
    }

    /**
     * A conexão vai ao endereço conferido: sem isto o nome seria resolvido de novo e poderia responder outro.
     *
     * @param  list<string>  $addresses
     */
    private static function pinned(string $url, array $addresses): string
    {
        $parts = (array) parse_url($url);
        $port = $parts['port'] ?? (strtolower((string) ($parts['scheme'] ?? '')) === 'https' ? 443 : 80);

        return ($parts['host'] ?? '').':'.$port.':'.implode(',', array_map(static fn (string $ip) => str_contains($ip, ':') ? "[$ip]" : $ip, $addresses));
    }

    /**
     * O endereço precisa ser http(s), com nome de domínio e resolver para um IP público.
     *
     * Quem digita o endereço é o escritório e quem busca é o servidor: sem esta conferência o campo viraria uma forma
     * de ler o que só a rede interna alcança (o metadata da nuvem, o Redis, o próprio Orvya). Por isso o nome é
     * resolvido aqui e os endereços reservados são recusados.
     *
     * @return list<string> os IPs conferidos
     */
    public static function assertPublicHttpUrl(string $url): array
    {
        $parts = parse_url($url);
        $scheme = strtolower((string) ($parts['scheme'] ?? ''));
        $host = strtolower((string) ($parts['host'] ?? ''));
        if (! in_array($scheme, ['http', 'https'], true) || $host === '') {
            throw Errors::field('sourceUrl', 'Informe um endereço começando por http:// ou https://.');
        }
        if (filter_var($host, FILTER_VALIDATE_IP) !== false || ! str_contains($host, '.')) {
            throw Errors::field('sourceUrl', 'Informe o endereço público de uma página da web.');
        }
        // Letra com acento ou outro caractere viraria outro nome na conexão, e não o conferido aqui.
        $addresses = preg_match('/^[a-z0-9._-]+$/D', $host) === 1 ? array_merge(gethostbynamel($host) ?: [], self::ipv6Of($host)) : [];
        if ($addresses === []) {
            throw Errors::field('sourceUrl', 'Não foi possível encontrar esse endereço na internet.');
        }
        foreach ($addresses as $ip) {
            if (filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE | FILTER_FLAG_GLOBAL_RANGE) === false) {
                throw Errors::field('sourceUrl', 'Informe o endereço público de uma página da web.');
            }
        }

        return $addresses;
    }

    /** Os dois endereços são do mesmo servidor (protocolo, nome e porta): o segredo guardado para um vale para o outro. */
    public static function sameServer(string $a, string $b): bool
    {
        $server = static function (string $url) {
            $parts = parse_url($url) ?: [];

            return array_map(static fn (string $key) => strtolower((string) ($parts[$key] ?? '')), ['scheme', 'host', 'port']);
        };

        return $server($a) === $server($b);
    }

    /** @return list<string> */
    private static function ipv6Of(string $host): array
    {
        $records = @dns_get_record($host, DNS_AAAA) ?: [];

        return array_values(array_filter(array_map(static fn (array $r) => (string) ($r['ipv6'] ?? ''), $records)));
    }

    /** Texto de uma página HTML, sem menu, script nem rodapé. */
    public static function htmlToText(string $html): string
    {
        $doc = new DOMDocument;
        $previous = libxml_use_internal_errors(true);
        $loaded = $doc->loadHTML('<?xml encoding="UTF-8">'.$html, LIBXML_NONET | LIBXML_NOERROR | LIBXML_NOWARNING);
        libxml_clear_errors();
        libxml_use_internal_errors($previous);
        if (! $loaded) {
            return '';
        }
        $pieces = [];
        self::walk($doc, $pieces);
        $text = implode('', $pieces);
        $text = preg_replace('/[ \t\x{00A0}]+/u', ' ', $text) ?? $text;
        $text = preg_replace('/ ?\n ?/', "\n", $text) ?? $text;
        $text = preg_replace('/\n{3,}/', "\n\n", $text) ?? $text;

        return trim($text);
    }

    /** @param list<string> $pieces */
    private static function walk(DOMNode $node, array &$pieces): void
    {
        $name = strtolower($node->nodeName);
        if (in_array($name, self::DROP_TAGS, true)) {
            return;
        }
        if ($node instanceof DOMText) {
            $pieces[] = $node->nodeValue ?? '';

            return;
        }
        foreach ($node->childNodes as $child) {
            self::walk($child, $pieces);
        }
        if (in_array($name, self::BLOCK_TAGS, true)) {
            $pieces[] = "\n";
        }
    }

    public static function cut(string $text): string
    {
        $text = trim($text);

        return mb_strlen($text) > self::MAX_CONTENT ? mb_substr($text, 0, self::MAX_CONTENT) : $text;
    }
}
