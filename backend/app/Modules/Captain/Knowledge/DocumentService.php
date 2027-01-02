<?php

namespace App\Modules\Captain\Knowledge;

use App\Core\Context\Ctx;
use App\Core\Database\Db;
use App\Core\Errors\AppError;
use App\Core\Errors\Errors;
use App\Core\Jobs\JobsService;
use App\Core\Services\AuditService;
use App\Core\Services\StorageService;
use App\Core\Support\Crypto;
use App\Models\CaptainAccount;
use App\Models\CaptainDocument;
use App\Models\CaptainResponse;
use App\Modules\Captain\Office\OfficeAccountService;
use App\Modules\Captain\Office\OfficeContext;
use App\Modules\Captain\Office\OfficePolicy;
use Illuminate\Support\Carbon;
use Throwable;

/**
 * Os documentos da base de conhecimento: entram (arquivo, endereço ou texto colado), são lidos em segundo plano e
 * viram perguntas e respostas esperando aprovação.
 *
 * O caminho é o do Captain do Chatwoot: criar o documento → ler o conteúdo → gerar as FAQs → apagar as FAQs antigas
 * que ninguém editou → gravar as novas. Lá são dois jobs (`CrawlJob` e `ResponseBuilderJob`); aqui é um só
 * ({@see JOB}), porque ler a página e gerar as FAQs acontece na mesma volta.
 */
class DocumentService
{
    public const JOB = 'captain.document.index';

    public const REEMBED_JOB = 'captain.response.reembed';

    public const KINDS = ['UPLOAD', 'URL', 'TEXT'];

    /** Releitura das páginas com acompanhamento ligado. */
    public const SYNC_JOB = 'captain.document.sync';

    private const EMPTY = 'Não foi encontrado conteúdo aproveitável neste documento.';

    private const INTERRUPTED = 'A leitura foi interrompida antes do fim. Peça para ler de novo.';

    private const PARTIAL = 'Uma parte do documento pode ter ficado fora da base. Peça para ler de novo ou divida-o em documentos menores.';

    private const STOPPED = 'A leitura parou antes do fim. Peça para ler de novo: ela continua de onde parou, sem gastar créditos com a parte já lida.';

    /** Prazo de uma volta da leitura, em segundos. */
    public const TIMEOUT = 900;

    /** Voltas seguidas de uma leitura: cabem as {@see FaqGenerator::MAX_PASSES} chamadas, mesmo com só duas em cada. */
    public const MAX_ROUNDS = 10;

    /** Páginas relidas por minuto na volta do cron, para não disparar tudo de uma vez. */
    public const SYNC_BATCH = 20;

    /**
     * Uma tentativa por leitura: o que a para (créditos, limite de pedidos) costuma continuar valendo em seguida. Quem quer
     * tentar outra vez usa "Ler de novo" na tela, e a leitura continua de onde parou.
     */
    private const INDEX_OPTS = ['attempts' => 1];

    public function __construct(
        private AssistantService $assistants,
        private DocumentSource $source,
        private FaqGenerator $generator,
        private ResponseService $responses,
        private StorageService $storage,
        private JobsService $jobs,
        private AuditService $audit,
        private OfficePolicy $policy,
    ) {}

    /** @return array<string, mixed> */
    public static function view(CaptainDocument $d): array
    {
        return [
            'id' => $d->id,
            'assistantId' => $d->assistantId,
            'title' => $d->title,
            'kind' => $d->kind,
            'sourceUrl' => $d->sourceUrl,
            'mimeType' => $d->mimeType,
            'sizeBytes' => $d->sizeBytes,
            'status' => $d->status,
            'error' => $d->error,
            'responseCount' => $d->responseCount,
            // A parte lida já está na base: ler de novo só acrescenta o que falta.
            'resumes' => $d->status === 'READY' && str_starts_with((string) $d->error, self::STOPPED) && FaqGenerator::resumes($d->id),
            'syncEnabled' => $d->syncEnabled,
            'lastSyncedAt' => $d->lastSyncedAt?->toIso8601String(),
            'createdAt' => $d->createdAt?->toIso8601String(),
        ];
    }

    /**
     * @param  array<string, mixed>  $filters
     * @return array<string, mixed>
     */
    public function list(string $assistantId, array $filters = []): array
    {
        $this->assistants->find($assistantId);
        self::releaseInterrupted();
        $q = CaptainDocument::query()->where('assistantId', $assistantId);
        if (isset($filters['status'])) {
            $q->where('status', $filters['status']);
        }
        $rows = $q->orderByDesc('createdAt')->orderBy('id')->get();

        return [
            'items' => $rows->map(static fn (CaptainDocument $d) => self::view($d))->all(),
            'limit' => $this->policy->documentLimit(OfficePolicy::planOf(Ctx::tenantId())),
        ];
    }

    /** "Lendo" bem depois do prazo: o processo que lia foi encerrado no meio, e ninguém mais mudaria a situação. */
    private static function releaseInterrupted(): void
    {
        CaptainDocument::query()->where('status', 'PROCESSING')->where('lastSyncAttemptedAt', '<', Carbon::now()->subSeconds(self::TIMEOUT + 300))
            ->update(['status' => 'FAILED', 'error' => self::INTERRUPTED]);
    }

    public function find(string $id): CaptainDocument
    {
        return CaptainDocument::query()->where('id', $id)->first()
            ?? throw Errors::notFound('Documento não encontrado.');
    }

    /**
     * Cria o documento e põe a leitura na fila.
     *
     * @param  array<string, mixed>  $input
     * @return array<string, mixed>
     */
    public function create(string $assistantId, array $input): array
    {
        $this->assistants->find($assistantId);
        $this->assertDocumentLimit();
        $kind = (string) $input['kind'];
        $document = match ($kind) {
            'TEXT' => $this->createText($assistantId, $input),
            'URL' => $this->createUrl($assistantId, $input),
            'UPLOAD' => $this->createUpload($assistantId, $input),
            default => throw Errors::field('kind', 'Escolha arquivo, endereço ou texto.'),
        };
        $this->audit->log(['action' => 'captain.document.create', 'entity' => 'CaptainDocument', 'entityId' => $document->id, 'after' => ['title' => $document->title, 'kind' => $document->kind]]);
        $this->jobs->enqueue(self::JOB, ['documentId' => $document->id, 'round' => 1], self::INDEX_OPTS);

        return self::view($document);
    }

    /** @param array<string, mixed> $input */
    private function createText(string $assistantId, array $input): CaptainDocument
    {
        $content = trim((string) ($input['content'] ?? ''));
        if ($content === '') {
            throw Errors::field('content', 'Cole o texto do documento.');
        }

        return CaptainDocument::query()->create([
            'tenantId' => Ctx::tenantId(),
            'assistantId' => $assistantId,
            'title' => self::title($input, 'Texto colado'),
            'kind' => 'TEXT',
            'content' => DocumentSource::cut($content),
            'sizeBytes' => strlen($content),
            'createdById' => Ctx::userId(),
        ]);
    }

    /** @param array<string, mixed> $input */
    private function createUrl(string $assistantId, array $input): CaptainDocument
    {
        $url = trim((string) ($input['sourceUrl'] ?? ''));
        DocumentSource::assertPublicHttpUrl($url);
        $duplicate = CaptainDocument::query()->where('assistantId', $assistantId)
            ->whereRaw('md5("sourceUrl") = md5(?)', [$url])->exists();
        if ($duplicate) {
            throw Errors::field('sourceUrl', 'Esse endereço já está na base de conhecimento deste assistente.');
        }

        return CaptainDocument::query()->create([
            'tenantId' => Ctx::tenantId(),
            'assistantId' => $assistantId,
            'title' => self::title($input, (string) (parse_url($url, PHP_URL_HOST) ?: $url)),
            'kind' => 'URL',
            'sourceUrl' => $url,
            'syncEnabled' => ($input['syncEnabled'] ?? false) === true,
            'createdById' => Ctx::userId(),
        ]);
    }

    /** @param array<string, mixed> $input */
    private function createUpload(string $assistantId, array $input): CaptainDocument
    {
        $name = trim((string) ($input['fileName'] ?? ''));
        $mime = strtolower(trim(explode(';', (string) ($input['mimeType'] ?? ''))[0]));
        $bytes = $input['bytes'] ?? base64_decode((string) ($input['data'] ?? ''), true);
        if ($name === '' || $bytes === false || $bytes === '') {
            throw Errors::field('data', 'Envie o arquivo do documento.');
        }
        $allowed = [DocumentSource::UPLOAD_PDF_TYPE, ...DocumentSource::UPLOAD_TEXT_TYPES];
        if (! in_array($mime, $allowed, true)) {
            throw Errors::field('data', "«{$name}»: envie um PDF ou um arquivo de texto (TXT, Markdown, CSV). Para um documento do Word, salve como PDF ou cole o texto.");
        }
        if (strlen($bytes) > DocumentSource::MAX_UPLOAD) {
            $mb = (int) (DocumentSource::MAX_UPLOAD / 1024 / 1024);
            throw Errors::field('data', "«{$name}»: o arquivo passa de {$mb} MB.");
        }
        if ($mime === DocumentSource::UPLOAD_PDF_TYPE && ! str_starts_with($bytes, '%PDF-')) {
            throw Errors::field('data', "«{$name}»: o arquivo não é um PDF.");
        }
        if ($mime !== DocumentSource::UPLOAD_PDF_TYPE && str_contains(DocumentSource::utf8($bytes), "\0")) {
            throw Errors::field('data', "«{$name}»: o arquivo não é de texto.");
        }
        $key = $this->storage->key(Ctx::tenantId(), 'captain-knowledge', $name);
        $this->storage->put($key, Crypto::encryptBuffer($bytes));

        return CaptainDocument::query()->create([
            'tenantId' => Ctx::tenantId(),
            'assistantId' => $assistantId,
            'title' => self::title($input, $name),
            'kind' => 'UPLOAD',
            'storageKey' => $key,
            'mimeType' => $mime,
            'sizeBytes' => strlen($bytes),
            'createdById' => Ctx::userId(),
        ]);
    }

    /** @param array<string, mixed> $input */
    public function update(string $id, array $input): array
    {
        $d = $this->find($id);
        $patch = [];
        if (isset($input['title'])) {
            $patch['title'] = mb_substr(trim((string) $input['title']), 0, 200);
        }
        if (isset($input['syncEnabled'])) {
            if ($d->kind !== 'URL' && $input['syncEnabled'] === true) {
                throw Errors::field('syncEnabled', 'Só um endereço da web pode ser acompanhado.');
            }
            $patch['syncEnabled'] = $input['syncEnabled'] === true;
        }
        if ($patch !== []) {
            $d->update($patch);
        }

        return self::view($d->refresh());
    }

    /** Lê o documento de novo e regera as FAQs. */
    public function reindex(string $id): array
    {
        self::releaseInterrupted();
        $d = $this->find($id);
        // O que já está na fila também vale: o job dele pode ter se perdido e, se não se perdeu, só um dos dois lê.
        if (CaptainDocument::query()->where('id', $d->id)->where('status', '<>', 'PROCESSING')->update(['status' => 'PENDING', 'error' => null]) === 0) {
            throw Errors::conflict('CAPTAIN_DOCUMENT_BUSY', 'Este documento já está sendo lido.');
        }
        // Sem o hash a releitura regera as FAQs mesmo que o conteúdo não tenha mudado: foi um pedido explícito.
        $this->jobs->enqueue(self::JOB, ['documentId' => $d->id, 'force' => true, 'round' => 1], self::INDEX_OPTS);

        return self::view($d->refresh());
    }

    public function delete(string $id): void
    {
        $d = $this->find($id);
        // As FAQs saem junto (ON DELETE CASCADE); o arquivo no armazenamento é apagado aqui.
        if ($d->storageKey !== null) {
            try {
                $this->storage->remove($d->storageKey);
            } catch (Throwable) {
                // Arquivo que já não está lá não impede a exclusão do documento.
            }
        }
        $d->delete();
        FaqGenerator::forget($d->id);
        $this->audit->log(['action' => 'captain.document.delete', 'entity' => 'CaptainDocument', 'entityId' => $id, 'before' => ['title' => $d->title]]);
    }

    /**
     * Toma o documento para ler: uma leitura por vez, ou a mesma parte seria cobrada duas vezes. O job de um pedido
     * (`$asked`) também não relê o que outro já leu até o fim.
     */
    private static function take(CaptainDocument $d, bool $asked): bool
    {
        $read = $d->status !== 'PENDING' && in_array($d->error, [null, self::EMPTY, self::PARTIAL], true);
        if ($d->status === 'PROCESSING' || ($asked && $read)) {
            return false;
        }
        $taken = CaptainDocument::query()->where('id', $d->id)->where('status', $d->status)
            ->update(['status' => 'PROCESSING', 'error' => null, 'lastSyncAttemptedAt' => Carbon::now()]);
        if ($taken === 0) {
            return false;
        }
        $d->refresh();

        return true;
    }

    /**
     * O trabalho de fundo: lê o conteúdo, gera as FAQs e grava.
     *
     * Como no `ResponseBuilderJob` do Chatwoot, as FAQs anteriores deste documento que ninguém editou saem antes de as
     * novas entrarem; as editadas à mão ficam, e também as que voltam iguais, com a aprovação que já tinham.
     *
     * O documento que não cabe no prazo é lido em mais de uma volta ({@see ReadingPaused}). O job de um pedido traz em
     * `round` a volta em que a leitura está; o da releitura diária não tem `round`.
     *
     * @param  array<string, mixed>  $data
     * @return array<string, mixed>
     */
    public function index(array $data): array
    {
        $documentId = (string) ($data['documentId'] ?? '');
        $asked = isset($data['round']);
        $round = (int) ($data['round'] ?? 1);
        self::releaseInterrupted();
        $d = CaptainDocument::query()->where('id', $documentId)->first();
        if ($d === null) {
            // Documento excluído entre o enfileiramento e a execução.
            return ['status' => 'GONE'];
        }
        // O documento na fila foi pedido por alguém ou parou no meio, mesmo que a releitura diária chegue antes.
        $force = $asked || $d->status === 'PENDING' || ($data['force'] ?? false) === true;
        $wasEmpty = $d->error === self::EMPTY;
        $wasPartial = $d->error === self::PARTIAL;
        if (! self::take($d, $asked)) {
            return ['status' => 'SKIPPED'];
        }
        $faqs = [];
        try {
            // A leitura que parou no meio segue no texto já baixado: a página pode ter mudado, e a parte já lida seria
            // cobrada de novo.
            $read = $force && $d->kind === 'URL' && FaqGenerator::resumes($d->id)
                ? ['text' => $d->content, 'attachments' => []]
                : $this->source->read($d);
            // O texto lido fica guardado: é o que a releitura compara e o que a tela mostra.
            if ($read['text'] !== $d->content) {
                $d->update(['content' => $read['text']]);
            } elseif ($wasEmpty && ! $force) {
                // O mesmo conteúdo que não rendeu pergunta nenhuma: consultar o modelo de novo só gastaria crédito.
                $d->update(['status' => 'FAILED', 'error' => self::EMPTY]);

                return ['status' => 'EMPTY'];
            }
            $hash = self::contentHash($read['text']);
            if (! $force && $hash !== null && $hash === $d->contentHash) {
                // A releitura trouxe o mesmo documento: as FAQs de antes continuam valendo, sem gastar crédito.
                $kept = (int) CaptainResponse::query()->where('documentId', $d->id)->count();
                $d->update(['status' => 'READY', 'error' => $wasPartial ? self::PARTIAL : null, 'responseCount' => $kept, 'lastSyncedAt' => Carbon::now()]);

                return ['status' => 'UNCHANGED', 'faqs' => $kept];
            }
            ['faqs' => $faqs, 'complete' => $complete, 'stopped' => $stopped] = $this->generator->generate($d, $read['text'], $read['attachments']);
            if ($stopped !== null) {
                throw $stopped;
            }
        } catch (Throwable $e) {
            if ($e instanceof ReadingPaused && $round < self::MAX_ROUNDS) {
                $d->update(['status' => 'PENDING']);
                $this->jobs->enqueue(self::JOB, ['documentId' => $d->id, 'round' => $round + 1, '__tenantId' => $d->tenantId], self::INDEX_OPTS);

                return ['status' => 'PAUSED'];
            }
            $this->stop($d, $faqs, $e);

            throw $e;
        }
        if ($faqs === []) {
            FaqGenerator::forget($d->id);
            $d->update(['status' => 'FAILED', 'error' => self::EMPTY]);

            return ['status' => 'EMPTY'];
        }
        $written = $this->replaceResponses($d, $faqs, $hash);
        $d->update([
            'status' => 'READY',
            // O texto que chegou ao teto foi cortado na leitura.
            'error' => $complete && mb_strlen($read['text']) < DocumentSource::MAX_CONTENT ? null : self::PARTIAL,
            'responseCount' => $written,
            'lastSyncedAt' => Carbon::now(),
        ]);
        FaqGenerator::forget($d->id);
        $this->responses->embedDocument($d->id);

        return ['status' => 'READY', 'faqs' => $written];
    }

    /**
     * A leitura parou por uma falha. As perguntas da parte já lida entram na base (o escritório pagou por elas), menos
     * quando tirariam as de uma leitura anterior: essas só saem quando a nova terminar.
     *
     * @param  list<array{question: string, answer: string}>  $faqs
     */
    private function stop(CaptainDocument $d, array $faqs, Throwable $e): void
    {
        // Só o recado escrito para a pessoa aparece na tela; o detalhe de uma falha inesperada fica no job.
        $reason = $e instanceof AppError ? $e->getMessage() : null;
        $error = $faqs === [] ? ($reason ?? 'Não foi possível ler este documento. Tente de novo.') : self::STOPPED.($reason === null ? '' : " Motivo: $reason");
        $patch = ['status' => 'FAILED', 'error' => mb_substr($error, 0, 500)];
        if ($faqs !== [] && self::outdated($d, $faqs) === []) {
            $patch = ['status' => 'READY', 'responseCount' => $this->replaceResponses($d, $faqs, null), 'lastSyncedAt' => Carbon::now()] + $patch;
        }
        $d->update($patch);
        $this->responses->embedDocument($d->id);
    }

    /**
     * As perguntas do documento que a leitura nova não traz iguais: saem da base, menos as editadas à mão.
     *
     * @param  list<array{question: string, answer: string}>  $faqs
     * @return list<string>
     */
    private static function outdated(CaptainDocument $d, array $faqs): array
    {
        $new = [];
        foreach ($faqs as $faq) {
            $new[$faq['question']."\n".$faq['answer']] = true;
        }

        return CaptainResponse::query()->where('documentId', $d->id)->where('edited', false)->get(['id', 'question', 'answer'])
            ->reject(static fn (CaptainResponse $r) => isset($new[$r->question."\n".$r->answer]))->pluck('id')->values()->all();
    }

    /**
     * A troca vale inteira ou não vale: parada no meio, ela tiraria da base as perguntas aprovadas sem pôr as novas. Os
     * vetores, que dependem de outro serviço, vêm depois ({@see ResponseService::embedDocument()}).
     *
     * @param  list<array{question: string, answer: string}>  $faqs
     * @return int quantas FAQs o documento tem agora
     */
    private function replaceResponses(CaptainDocument $d, array $faqs, ?string $hash): int
    {
        return Db::tx(static function () use ($d, $faqs, $hash): int {
            CaptainResponse::query()->whereIn('id', self::outdated($d, $faqs))->delete();
            $kept = CaptainResponse::query()->where('documentId', $d->id)->pluck('question')->all();
            $keptFingerprints = array_map(static fn (string $q) => mb_strtolower(trim($q)), $kept);
            foreach ($faqs as $faq) {
                if (in_array(mb_strtolower(trim($faq['question'])), $keptFingerprints, true)) {
                    continue;
                }
                CaptainResponse::query()->create([
                    'tenantId' => $d->tenantId,
                    'assistantId' => $d->assistantId,
                    'documentId' => $d->id,
                    'question' => $faq['question'],
                    'answer' => $faq['answer'],
                    'status' => 'PENDING',
                    'source' => 'DOCUMENT',
                ]);
            }
            if ($hash !== null) {
                $d->update(['contentHash' => $hash]);
            }

            return (int) CaptainResponse::query()->where('documentId', $d->id)->count();
        });
    }

    /** O hash do texto lido, para a releitura saber se mudou algo. */
    private static function contentHash(string $text): ?string
    {
        // Do PDF o conteúdo não passa por aqui (vai direto ao modelo): sem texto, sem hash.
        return $text !== '' ? hash('sha256', $text) : null;
    }

    /**
     * Releitura das páginas acompanhadas, uma volta do cron: todas as que ainda não foram lidas hoje, em levas de
     * {@see SYNC_BATCH} por minuto. Fica de fora a do escritório sem o Orvya IA no plano ou com a base desligada: a
     * leitura só falharia.
     */
    public function syncDue(): array
    {
        // O dia de Brasília, e não um número de horas: a página lida ontem à tarde também é relida nesta madrugada.
        $today = Carbon::now(OfficeContext::TZ)->startOfDay()->utc();
        $due = CaptainDocument::admin()->where('kind', 'URL')->where('syncEnabled', true)
            ->where(static fn ($w) => $w->whereNull('lastSyncAttemptedAt')->orWhere('lastSyncAttemptedAt', '<', $today))
            ->orderByRaw('"lastSyncAttemptedAt" nulls first')
            ->get(['id', 'tenantId']);
        $uses = [];
        $queued = 0;
        foreach ($due as $d) {
            if (! ($uses[$d->tenantId] ??= $this->usesKnowledge($d->tenantId))) {
                continue;
            }
            $this->jobs->enqueue(self::JOB, ['documentId' => $d->id, '__tenantId' => $d->tenantId], self::INDEX_OPTS + ['delay' => intdiv($queued, self::SYNC_BATCH) * 60_000]);
            $queued++;
        }

        return ['enfileirados' => $queued];
    }

    private function usesKnowledge(string $tenantId): bool
    {
        $a = CaptainAccount::admin()->where('tenantId', $tenantId)->first();

        return $this->policy->availableFor($tenantId) && ($a === null || OfficeAccountService::features($a)['knowledge']);
    }

    private function assertDocumentLimit(): void
    {
        $limit = $this->policy->documentLimit(OfficePolicy::planOf(Ctx::tenantId()));
        if (CaptainDocument::query()->count() >= $limit) {
            throw Errors::planLimit('O plano permite '.($limit === 1 ? '1 documento' : "$limit documentos").' na base de conhecimento.');
        }
    }

    /** @param array<string, mixed> $input */
    private static function title(array $input, string $fallback): string
    {
        $title = trim((string) ($input['title'] ?? ''));

        return mb_substr($title !== '' ? $title : $fallback, 0, 200);
    }
}
