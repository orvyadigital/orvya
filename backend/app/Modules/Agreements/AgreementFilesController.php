<?php

namespace App\Modules\Agreements;

use App\Core\Errors\Errors;
use App\Core\Http\Attributes\PublicRoute;
use App\Core\Http\Attributes\SkipCsrf;
use App\Core\Http\Controller;
use App\Core\Services\AuditService;
use App\Core\Services\StorageService;
use App\Models\Agreement;
use App\Models\Document;
use Illuminate\Http\Request;
use Illuminate\Http\Response;

/** `GET /api/atende/arquivos/{id}`: PDF de um acordo feito pelo assistente, com a mesma chave das ferramentas. */
#[PublicRoute]
#[SkipCsrf]
class AgreementFilesController extends Controller
{
    public function __construct(private StorageService $storage, private AuditService $audit) {}

    public function show(Request $request, string $id): Response
    {
        $settings = AgreementToolsController::guard($request);

        return AgreementActor::run($settings, function () use ($id) {
            $agreement = Agreement::query()->where(static fn ($q) => $q->where('signedDocumentId', $id)->orWhere('slipsDocumentId', $id))->first(['id']);
            $document = $agreement ? Document::query()->where('id', $id)->whereNull('deletedAt')->first() : null;
            if (! $document?->storageKey) {
                throw Errors::notFound('Arquivo não encontrado.');
            }
            $bytes = $this->storage->getBuffer($document->storageKey);
            $this->audit->log(['action' => 'agreement.file', 'entity' => 'Agreement', 'entityId' => $agreement->id, 'after' => ['documento' => $document->id], 'source' => 'SYSTEM']);

            return new Response($bytes, 200, [
                'Content-Type' => 'application/pdf', 'Content-Length' => (string) strlen($bytes), 'Content-Disposition' => 'attachment; filename="acordo.pdf"',
                'Cache-Control' => 'no-store, private', 'X-Content-Type-Options' => 'nosniff',
            ]);
        });
    }
}
