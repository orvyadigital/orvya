<?php

namespace App\Modules\Drive;

use App\Core\Context\Ctx;
use App\Core\Errors\AppError;
use App\Core\Errors\Errors;
use App\Core\Http\Http;
use App\Core\Services\AuditService;
use App\Models\Consultation;
use App\Models\Contact;
use App\Models\Document;
use App\Models\GoogleDriveFolder;
use App\Models\Matter;
use App\Models\OdsignEnvelope;
use App\Models\User;
use App\Modules\Activities\ActivityUtils;
use App\Modules\Documents\DocumentsService;
use App\Modules\Documents\Files;
use App\Modules\Odsign\OdsignEnvelopesService;
use Symfony\Component\HttpFoundation\Response;

/**
 * Arquivos entre o Orvya e o Google Drive da pessoa: trazer o que ela escolheu, guardar um documento lá e a pasta do Drive
 * de cada processo, contato e atendimento.
 */
class DriveFiles
{
    private const MAX_BYTES = 25 * 1024 * 1024;

    private const OFFICE = 'application/vnd.openxmlformats-officedocument.';

    /** Documentos do próprio Google não têm arquivo: saem no formato do Office ou em PDF. */
    private const EXPORT = [
        'application/vnd.google-apps.document' => ['docx', self::OFFICE.'wordprocessingml.document'],
        'application/vnd.google-apps.spreadsheet' => ['xlsx', self::OFFICE.'spreadsheetml.sheet'],
        'application/vnd.google-apps.presentation' => ['pptx', self::OFFICE.'presentationml.presentation'],
        'application/vnd.google-apps.drawing' => ['pdf', 'application/pdf'],
    ];

    /** Campo do vínculo => modelo e coluna com o nome do registro. */
    private const LINKS = ['matterId' => [Matter::class, 'title'], 'contactId' => [Contact::class, 'name'], 'consultationId' => [Consultation::class, 'subject']];

    public function __construct(private DriveConnections $connections, private DocumentsService $documents, private AuditService $audit) {}

    /** Traz um arquivo escolhido: o conteúdo segue para a tela, que o trata como um arquivo do computador. */
    public function download(string $id, bool $pdf): Response
    {
        $drive = $this->connections->client();
        $f = $drive->file($id);
        $name = Files::fixFileName((string) ($f['name'] ?? 'arquivo'));
        $mime = (string) ($f['mimeType'] ?? '');
        if (str_starts_with($mime, 'application/vnd.google-apps.')) {
            $as = self::EXPORT[$mime] ?? throw Errors::rule('DRIVE_UNSUPPORTED', "«{$name}» não é um arquivo que possa ser trazido. Guarde o link dele nos documentos.");
            [$ext, $target] = $pdf ? ['pdf', 'application/pdf'] : $as;
            $bytes = $drive->export($id, $target);
            $name .= ".$ext";
        } else {
            if (($f['capabilities']['canDownload'] ?? true) === false) {
                throw Errors::forbidden("O dono de «{$name}» não permite baixar o arquivo.", 'DRIVE_FORBIDDEN');
            }
            if ((int) ($f['size'] ?? 0) > self::MAX_BYTES) {
                throw Errors::rule('DRIVE_TOO_LARGE', "«{$name}» passa de 25 MB. Guarde o link dele nos documentos.");
            }
            $bytes = $drive->download($id);
        }
        if (strlen($bytes) > self::MAX_BYTES) {
            throw Errors::rule('DRIVE_TOO_LARGE', "«{$name}» passa de 25 MB. Guarde o link dele nos documentos.");
        }

        return Http::sendFile($bytes, $name, Files::detectContentType($bytes, $target ?? $mime, $name));
    }

    /**
     * Guarda no Drive um documento ou o arquivo de um envelope: na pasta do processo, do atendimento ou do contato dele,
     * se a pessoa tem acesso a ela, ou em Meu Drive.
     *
     * @param  array{documentId?: ?string, envelopeId?: ?string, kind?: ?string}  $input
     * @return array{id: string, name: string, url: ?string, folder: ?string}
     */
    public function save(array $input): array
    {
        $drive = $this->connections->client();
        if (! empty($input['documentId'])) {
            $file = $this->documents->fileToSend($input['documentId'], self::MAX_BYTES);
            $links = Document::query()->findOrFail($input['documentId'], ['matterId', 'consultationId', 'contactId'])->only(['matterId', 'consultationId', 'contactId']);
            $entity = ['Document', $input['documentId']];
        } else {
            $envelopes = app(OdsignEnvelopesService::class);
            $e = $envelopes->file((string) $input['envelopeId'], $input['kind'] ?? 'signed');
            $file = ['bytes' => $e['body'], 'name' => $e['name']];
            $links = ['contactId' => $e['contactId'], 'matterId' => OdsignEnvelope::query()->where('id', $input['envelopeId'])->value('matterId')];
            $entity = ['OdsignEnvelope', (string) $input['envelopeId']];
        }
        $folder = null;
        foreach (['matterId', 'consultationId', 'contactId'] as $field) {
            $folder ??= ! empty($links[$field]) ? GoogleDriveFolder::query()->where($field, $links[$field])->first() : null;
        }
        $mime = Files::detectContentType($file['bytes'], null, $file['name']);
        try {
            if ($folder !== null) {
                // Uma pasta na lixeira aceitaria o arquivo, que sumiria com ela.
                $drive->file($folder->folderId);
            }
            $saved = $drive->upload($file['name'], $mime, $file['bytes'], $folder?->folderId);
        } catch (AppError $e) {
            // A pasta está na lixeira, ou é de outra pessoa e não foi aberta por esta no Orvya: o arquivo vai para Meu Drive, e a tela diz isso.
            if ($folder === null || ! in_array($e->errorCode, ['DRIVE_NOT_FOUND', 'DRIVE_FORBIDDEN'], true)) {
                throw $e;
            }
            $folder = null;
            $saved = $drive->upload($file['name'], $mime, $file['bytes'], null);
        }
        $this->audit->log(['action' => 'drive.save', 'entity' => $entity[0], 'entityId' => $entity[1], 'after' => ['fileName' => $file['name'], 'folder' => $folder?->name]]);

        return ['id' => (string) ($saved['id'] ?? ''), 'name' => $file['name'], 'url' => $saved['webViewLink'] ?? null, 'folder' => $folder?->name];
    }

    // ------------------------------------------------------------------ Pasta do processo, contato ou atendimento

    /**
     * O registro da pasta, que a pessoa precisa ver.
     *
     * @param  array<string, ?string>  $input
     * @return array{0: string, 1: string, 2: string} campo, ID e nome do registro
     */
    private static function target(array $input): array
    {
        $given = array_filter(array_intersect_key($input, self::LINKS));
        if (count($given) !== 1) {
            throw Errors::field('matterId', 'Informe o processo, o contato ou o atendimento.');
        }
        $field = (string) array_key_first($given);
        [$model, $name] = self::LINKS[$field];
        $q = $model::query()->where('id', $given[$field])->whereNull('deletedAt');
        if ($field !== 'contactId') {
            $q->where($field === 'matterId' ? ActivityUtils::visibleMatterWhere(Ctx::member()) : ActivityUtils::visibleConsultationWhere(Ctx::member()));
        }
        $row = $q->first(['id', $name]) ?? throw Errors::notFound();

        return [$field, $row->id, (string) $row->$name];
    }

    /** @return array{folder: ?array<string, mixed>} */
    public function folder(array $input): array
    {
        [$field, $id] = self::target($input);

        return ['folder' => self::view(GoogleDriveFolder::query()->where($field, $id)->first())];
    }

    private static function view(?GoogleDriveFolder $f): ?array
    {
        return $f ? ['id' => $f->id, 'name' => $f->name, 'url' => $f->url, 'createdByName' => User::admin()->where('id', $f->createdById)->value('name'), 'createdAt' => $f->createdAt->toIso8601String()] : null;
    }

    /** Vincula a pasta escolhida (`folderId`) ou, sem ela, cria uma com o nome do registro. Substitui a que houver. */
    public function setFolder(array $input): array
    {
        [$field, $id, $name] = self::target($input);
        $drive = $this->connections->client();
        if (! empty($input['folderId'])) {
            $f = $drive->file($input['folderId']);
            if (($f['mimeType'] ?? null) !== DriveClient::FOLDER) {
                throw Errors::field('folderId', 'Escolha uma pasta.');
            }
        } else {
            $f = $drive->createFolder(mb_substr($name, 0, 200));
        }
        $row = GoogleDriveFolder::query()->updateOrCreate([$field => $id, 'tenantId' => Ctx::tenantId()], [
            'folderId' => (string) $f['id'], 'name' => mb_substr((string) $f['name'], 0, 300), 'url' => (string) ($f['webViewLink'] ?? ''), 'createdById' => Ctx::userId(),
        ]);
        $this->audit->log(['action' => 'drive.folder.link', 'entity' => ucfirst(substr($field, 0, -2)), 'entityId' => $id, 'after' => ['folder' => $row->name]]);

        return ['folder' => self::view($row)];
    }

    /** Tira só o vínculo: a pasta e os arquivos continuam no Google Drive. */
    public function removeFolder(array $input): array
    {
        [$field, $id] = self::target($input);
        $row = GoogleDriveFolder::query()->where($field, $id)->first();
        if ($row) {
            $row->delete();
            $this->audit->log(['action' => 'drive.folder.unlink', 'entity' => ucfirst(substr($field, 0, -2)), 'entityId' => $id, 'before' => ['folder' => $row->name]]);
        }

        return ['folder' => null];
    }
}
