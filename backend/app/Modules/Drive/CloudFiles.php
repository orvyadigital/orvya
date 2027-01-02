<?php

namespace App\Modules\Drive;

use App\Core\Context\Ctx;
use App\Core\Errors\AppError;
use App\Core\Errors\Errors;
use App\Core\Http\Http;
use App\Core\Services\AuditService;
use App\Core\Shared\Permissions;
use App\Core\Shared\Uploads;
use App\Models\BoxFolder;
use App\Models\Consultation;
use App\Models\Contact;
use App\Models\Document;
use App\Models\DropboxFolder;
use App\Models\GoogleDriveFolder;
use App\Models\Matter;
use App\Models\OdsignEnvelope;
use App\Models\OneDriveFolder;
use App\Modules\Activities\ActivityUtils;
use App\Modules\Documents\DocumentsService;
use App\Modules\Documents\Files;
use App\Modules\Odsign\OdsignEnvelopesService;
use Symfony\Component\HttpFoundation\Response;

/**
 * Arquivos entre o Orvya e o Google Drive, o OneDrive, o Dropbox ou o Box da pessoa: trazer o que ela escolheu, guardar um
 * documento lá e a pasta de cada processo, contato e atendimento.
 */
abstract class CloudFiles
{
    /** @var class-string<GoogleDriveFolder|OneDriveFolder|DropboxFolder|BoxFolder> */
    protected const FOLDER = GoogleDriveFolder::class;

    /** Campo do vínculo => modelo e coluna com o nome do registro. */
    private const LINKS = ['matterId' => [Matter::class, 'title'], 'contactId' => [Contact::class, 'name'], 'consultationId' => [Consultation::class, 'subject']];

    public function __construct(protected CloudConnections $connections, private DocumentsService $documents, private AuditService $audit) {}

    /** Traz um arquivo escolhido: o conteúdo segue para a tela, que o trata como um arquivo do computador. */
    abstract public function download(string $id, bool $pdf): Response;

    protected static function send(string $bytes, string $name, string $mime): Response
    {
        self::fits($name, strlen($bytes));

        return Http::sendFile($bytes, $name, Files::detectContentType($bytes, $mime, $name));
    }

    protected static function fits(string $name, int $size): void
    {
        if ($size > Uploads::UPLOAD_MAX_FILE_BYTES) {
            throw Errors::rule('DRIVE_TOO_LARGE', "«{$name}» passa de ".intdiv(Uploads::UPLOAD_MAX_FILE_BYTES, 1024 * 1024).' MB. Guarde o link dele nos documentos.');
        }
    }

    /** @param  array<string, mixed>  $after */
    private function log(string $action, string $entity, string $id, array $after, string $when = 'after'): void
    {
        $this->audit->log(['action' => $this->connections::AUDIT.".$action", 'entity' => $entity, 'entityId' => $id, $when => $after]);
    }

    /**
     * Guarda no serviço um documento ou o arquivo de um envelope: na pasta do processo, do atendimento ou do contato dele
     * (`folderFields`), se a pessoa tem acesso a ela, ou no início do armazenamento dela.
     *
     * @param  array{documentId?: ?string, envelopeId?: ?string, kind?: ?string}  $input
     * @return array{id: string, name: string, url: ?string, folder: ?string}
     */
    public function save(array $input): array
    {
        $drive = $this->connections->client();
        if (! empty($input['documentId'])) {
            $file = $this->documents->fileToSend($input['documentId'], Uploads::UPLOAD_MAX_FILE_BYTES);
            $fields = ['matterId', 'consultationId', 'contactId', 'restrictedMatterId'];
            $links = Document::query()->findOrFail($input['documentId'], $fields)->only($fields);
            $entity = ['Document', $input['documentId']];
        } else {
            $envelopes = app(OdsignEnvelopesService::class);
            $e = $envelopes->file((string) $input['envelopeId'], $input['kind'] ?? 'signed');
            $file = ['bytes' => $e['body'], 'name' => $e['name']];
            $links = ['contactId' => $e['contactId'], 'matterId' => OdsignEnvelope::query()->where('id', $input['envelopeId'])->value('matterId')];
            $entity = ['OdsignEnvelope', (string) $input['envelopeId']];
        }
        $folder = null;
        foreach (self::folderFields($links) as $field) {
            $folder ??= static::FOLDER::query()->where($field, $links[$field])->first();
        }
        $mime = Files::detectContentType($file['bytes'], null, $file['name']);
        try {
            if ($folder !== null) {
                // Uma pasta na lixeira aceitaria o arquivo, que sumiria com ela.
                $drive->item($folder->folderId);
            }
            $saved = $drive->upload($file['name'], $mime, $file['bytes'], $folder?->folderId);
        } catch (AppError $e) {
            // A pasta está na lixeira, ou é de outra pessoa e não está ao alcance desta: o arquivo vai para o início do armazenamento dela, e a tela diz isso.
            if ($folder === null || ! in_array($e->errorCode, ['DRIVE_NOT_FOUND', 'DRIVE_FORBIDDEN'], true)) {
                throw $e;
            }
            $folder = null;
            $saved = $drive->upload($file['name'], $mime, $file['bytes'], null);
        }
        $this->log('save', $entity[0], $entity[1], ['fileName' => $file['name'], 'folder' => $folder?->name]);

        return ['id' => $saved['id'], 'name' => $file['name'], 'url' => $saved['url'] ?: null, 'folder' => $folder?->name];
    }

    /**
     * Os vínculos com a pasta que o arquivo pode usar, na ordem de preferência. O de processo que nem todos veem só vai para a
     * do próprio processo ou atendimento: a do contato é do escritório inteiro.
     *
     * @param  array<string, ?string>  $links
     * @return array<int, string>
     */
    private static function folderFields(array $links): array
    {
        $fields = array_values(array_filter(['matterId', 'consultationId', 'contactId'], static fn (string $field) => ! empty($links[$field])));
        $consultation = empty($links['consultationId']) ? null : Consultation::query()->where('id', $links['consultationId'])->first(['id', 'matterId', 'restrictedMatterId']);
        $matters = array_filter([$links['matterId'] ?? null, $links['restrictedMatterId'] ?? null, $consultation?->matterId, $consultation?->restrictedMatterId]);
        $restricted = $matters !== [] && Matter::query()->whereIn('id', $matters)->where(static fn ($q) => $q->where('visibility', '<>', 'PUBLIC')->orWhere('judicialSecrecy', true))->exists();

        return $restricted ? array_slice(array_diff($fields, ['contactId']), 0, 1) : $fields;
    }

    // ------------------------------------------------------------------ Pasta do processo, contato ou atendimento

    /**
     * O registro da pasta, que a pessoa precisa ver e, com `$edit`, poder editar.
     *
     * @param  array<string, ?string>  $input
     * @return array{0: string, 1: string, 2: string, 3: bool} campo, ID e nome do registro, e se a pessoa pode editá-lo
     */
    private static function target(array $input, bool $edit = false): array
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
        $row = $q->first() ?? throw Errors::notFound();
        $canEdit = Permissions::canEditRecord(Ctx::member(), $row);
        if ($edit && ! $canEdit) {
            throw Errors::forbidden();
        }

        return [$field, $row->id, (string) $row->$name, $canEdit];
    }

    /** @return array{folder: ?array<string, mixed>, canEdit: bool} */
    public function folder(array $input): array
    {
        [$field, $id, , $canEdit] = self::target($input);

        return ['folder' => self::view(static::FOLDER::query()->where($field, $id)->first()), 'canEdit' => $canEdit];
    }

    private static function view(GoogleDriveFolder|OneDriveFolder|DropboxFolder|BoxFolder|null $f): ?array
    {
        return $f ? ['id' => $f->id, 'name' => $f->name, 'url' => $f->url] : null;
    }

    /** Vincula a pasta escolhida (`folderId`) ou, sem ela, cria uma com o nome do registro. Substitui a que houver. */
    public function setFolder(array $input): array
    {
        [$field, $id, $name] = self::target($input, true);
        $drive = $this->connections->client();
        if (! empty($input['folderId'])) {
            $f = $drive->item($input['folderId']);
            if (! $f['folder']) {
                throw Errors::field('folderId', 'Escolha uma pasta.');
            }
            if (($f['writable'] ?? true) === false) {
                throw Errors::field('folderId', 'Você não pode salvar arquivos nesta pasta. Escolha outra.');
            }
        } else {
            $f = $drive->createFolder(mb_substr($name, 0, 200));
        }
        $row = static::FOLDER::query()->updateOrCreate([$field => $id, 'tenantId' => Ctx::tenantId()], [
            'folderId' => $f['id'], 'name' => mb_substr($f['name'], 0, 300), 'url' => $f['url'], 'createdById' => Ctx::userId(),
        ]);
        $this->log('folder.link', ucfirst(substr($field, 0, -2)), $id, ['folder' => $row->name]);

        return ['folder' => self::view($row)];
    }

    /** Tira só o vínculo: a pasta e os arquivos continuam no serviço. */
    public function removeFolder(array $input): array
    {
        [$field, $id] = self::target($input, true);
        $row = static::FOLDER::query()->where($field, $id)->first();
        if ($row) {
            $row->delete();
            $this->log('folder.unlink', ucfirst(substr($field, 0, -2)), $id, ['folder' => $row->name], 'before');
        }

        return ['folder' => null];
    }
}
